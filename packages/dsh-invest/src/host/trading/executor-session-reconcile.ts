/**
 * 执行会话对账：把本地日志与 venue 的挂单/账户状态比一次，差异写成
 * `reconcile/*`，绝不改写历史。
 *
 * 触发点是「打开/恢复会话」和 `executor.reconcile` 动作。差异不自动补单：
 * `reconcile/assigned` 指向 1:1 的 agent session（有 link 时），由它决定补记/撤单；
 * 没有 link 时保留 pending，UI 只显示差异。
 *
 * @module dsh-invest/host/trading/executor-session-reconcile
 */

import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ComposedExecutorRef, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import type { OpenedExecution } from './executor-host.ts';
import { redactMessage } from './executor-adapter.ts';
import { planReconcile } from './reconcile-policy.ts';
import type { ReconcilePolicyConfig } from '../../shared/trading/index.ts';

/** 一条差异交给 agent 时的 prompt 内容。 */
export interface ReconcileNotifyInput {
  readonly executorSessionId: string;
  readonly sessionId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: string;
  readonly diffs: readonly ReconcileDiff[];
}

export interface ExecutorSessionReconcileOptions {
  readonly handle: ExecutorSessionHandle;
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>;
  append(event: PendingExecutorEvent): Promise<void>;
  readonly now?: () => number;
  /** 一次差异交给 agent 的 SLA；缺省 5 分钟。 */
  readonly slaMs?: number;
  /** 这条执行会话选中的对账策略；缺省 `record`。 */
  readonly policy?: { readonly id?: string; readonly config?: ReconcilePolicyConfig };
  /**
   * 给 agent 发 prompt。返回 false 表示这条会话当前接不上（不在线/没有通道）——
   * 差异仍然保持 open，只是没叫醒；不要因此把 drift 改成 resolved。
   */
  notifyAgent?(input: ReconcileNotifyInput): Promise<boolean>;
  /** `auto-review` 选后台新会话时的会话 id；拿不到就回落到绑定的会话。 */
  ensureReviewSession?(executorSessionId: string): Promise<string | undefined>;
  /** 拉总闸（`halt` 策略）。 */
  halt?(executorSessionId: string): Promise<void> | void;
}

export interface ReconcileReport {
  readonly checked: number;
  readonly drift: number;
  readonly resolved: number;
  readonly failed: number;
}

export interface ReconcileDiff {
  readonly field: string;
  readonly local: string;
  readonly external: string;
}

const OPEN_STATUSES: ReadonlySet<string> = new Set(['intent', 'submitted', 'ack', 'partial']);
const DEFAULT_SLA_MS = 5 * 60_000;

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function idOf(value: unknown): string | undefined {
  const row = record(value);
  if (row === undefined) return undefined;
  for (const key of ['clientOrderId', 'venueOrderId', 'orderId', 'id'] as const) {
    if (typeof row[key] === 'string' && row[key] !== '') return row[key] as string;
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return redactMessage(error instanceof Error ? error.message : String(error));
}

/** 从日志里找 1:1 link 的 agent session；没有就是 undefined。 */
export function linkedAgentSessionOf(events: readonly ExecutorEvent[]): string | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.type !== 'link/agent') continue;
    const data = record(event.data);
    if (typeof data?.['sessionId'] === 'string' && data['sessionId'] !== '') return data['sessionId'];
  }
  return undefined;
}

/**
 * 对账一条会话。每个 executor 独立比较；一个失败不影响其它 executor。
 * 返回计数，不抛错 —— 对账失败本身要写成事件，而不是让页面读不到快照。
 */
export async function reconcileExecutorSession(options: ExecutorSessionReconcileOptions): Promise<ReconcileReport> {
  const events: ExecutorEvent[] = [];
  for await (const event of options.handle.events()) events.push(event);
  const projection = projectExecutorSession(events);
  const agentSessionId = linkedAgentSessionOf(events);
  const slaMs = options.slaMs ?? DEFAULT_SLA_MS;
  let checked = 0;
  let drift = 0;
  let resolved = 0;
  let failed = 0;
  /** halt 会停掉会话（compose/handle 随之关闭），所以只能等本轮记录都落完再拉。 */
  let haltRequested = false;

  for (const entry of options.handle.header.compose.executors) {
    let opened: OpenedExecution;
    try {
      opened = await options.openExecution(entry);
    } catch (error) {
      failed += 1;
      await options.append({
        type: 'reconcile/failed',
        data: { executorId: entry.executorId, accountId: entry.accountId, message: messageOf(error) },
      });
      continue;
    }
    const { trading, tradingAccount } = opened;
    if (typeof trading.reconcile !== 'function' && typeof trading.openOrders !== 'function') continue;
    checked += 1;
    await options.append({
      type: 'reconcile/started',
      data: { executorId: entry.executorId, accountId: entry.accountId, trigger: 'manual' },
    });
    /* `started` 打开的那一行必须有人关：干净通过时也要写 finished，否则投影里
     * 每 5 分钟多一条永远停在 started 的行。 */
    const runSeq = options.handle.lastSeq;
    const finish = async (count: number): Promise<void> => {
      await options.append({
        type: 'reconcile/finished',
        data: { executorId: entry.executorId, accountId: entry.accountId, sourceSeq: runSeq, count },
      });
    };

    const diffs: ReconcileDiff[] = [];
    try {
      if (typeof trading.reconcile === 'function') {
        const result = await trading.reconcile(tradingAccount);
        if (!result.ok) {
          diffs.push({ field: 'venue', local: 'ok', external: result.message ?? 'venue mismatch' });
        }
      }
      if (typeof trading.openOrders === 'function') {
        const external = await trading.openOrders(tradingAccount);
        const externalIds = new Set(external.map(idOf).filter((id): id is string => id !== undefined));
        const localOpen = Object.values(projection.orders).filter((order) =>
          order.executorId === entry.executorId
          && order.accountId === entry.accountId
          && OPEN_STATUSES.has(order.status));
        for (const order of localOpen) {
          const matched = externalIds.has(order.clientOrderId)
            || (order.venueOrderId !== undefined && externalIds.has(order.venueOrderId));
          if (!matched) diffs.push({ field: 'open-order', local: order.clientOrderId, external: 'missing' });
        }
        for (const id of externalIds) {
          const local = localOpen.some((order) => order.clientOrderId === id || order.venueOrderId === id);
          if (!local) diffs.push({ field: 'external-order', local: 'missing', external: id });
        }
      }
    } catch (error) {
      failed += 1;
      await options.append({
        type: 'reconcile/failed',
        data: { executorId: entry.executorId, accountId: entry.accountId, message: messageOf(error) },
      });
      await finish(0);
      continue;
    }

    if (diffs.length === 0) {
      // 之前留下的未解决差异现在一致了：关闭它，而不是让 UI 永远停在 drift。
      const open = projection.reconcile.find((row) =>
        row.executorId === entry.executorId
        && row.accountId === entry.accountId
        && (row.status === 'drift' || row.status === 'assigned'));
      if (open !== undefined) {
        await options.append({
          type: 'reconcile/resolved',
          data: {
            taskId: open.taskId ?? `task:${open.key}`,
            executorId: entry.executorId,
            diff: [],
            resolvedBy: 'system',
          },
        });
        resolved += 1;
      }
      await finish(0);
      continue;
    }

    const plan = planReconcile(options.policy?.id, options.policy?.config);
    /*
     * halt 留到本轮 append 全部落完后再拉：停会话会关闭 compose/handle，
     * 先拉的话 drift/assigned/finished 就成了「停后写入」。
     */
    if (plan.halt) haltRequested = true;
    drift += 1;
    await options.append({
      type: 'reconcile/drift',
      data: {
        executorId: entry.executorId,
        accountId: entry.accountId,
        trigger: 'periodic',
        mode: entry.mode,
        diff: diffs,
        source: 'venue',
        severity: 'warn',
        requiresAgent: true,
      },
    });
    let targetSessionId = agentSessionId;
    if (plan.assign) {
      const sourceSeq = options.handle.lastSeq;
      /*
       * `new` 拿不到后台会话时回落到绑定的会话：少一个后台会话，好过把差异
       * 只留在盘上没人看。
       */
      if (plan.target === 'new' && options.ensureReviewSession !== undefined) {
        targetSessionId = await options.ensureReviewSession(options.handle.id) ?? agentSessionId;
      }
      await options.append({
        type: 'reconcile/assigned',
        data: {
          taskId: `task:${entry.executorId}:${String(sourceSeq)}`,
          ...(targetSessionId === undefined ? {} : { sessionId: targetSessionId }),
          sourceSeq,
          slaMs,
          channels: ['agent'],
        },
      });
    }
    if (plan.notify && targetSessionId !== undefined && options.notifyAgent !== undefined) {
      /*
       * prompt 失败只代表「这次没叫醒」：差异仍然是 open，下一轮对账还会再试，
       * 不要在这里把 assigned 回滚成别的状态。
       */
      await options.notifyAgent({
        executorSessionId: options.handle.id,
        sessionId: targetSessionId,
        executorId: entry.executorId,
        accountId: entry.accountId,
        mode: entry.mode,
        diffs,
      }).catch(() => false);
    }
    await finish(diffs.length);
  }

  if (haltRequested) await options.halt?.(options.handle.id);
  return { checked, drift, resolved, failed };
}
