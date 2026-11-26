/**
 * v2 header/快照 → v1 wire view 的过渡适配。
 *
 * cutover 期间宿主产的是 v2 header + `ExecutorSessionSnapshotLog`，而浏览器半读的仍是
 * `createExecutorSessionView` 的 v1 形状。这一层只搬运字段，不重新解释语义：v2 里没有的
 * 事实（账号余额、事件时间）宁可留空，也不在适配层里另造一份。
 *
 * @module dsh-invest-executor-api/log-view
 */

import {
  DEFAULT_CLOCK_EVERY_MS,
  parseClockSchedule,
  type ClockSchedule,
  type ComposedAccountLog,
  type ExecutorSessionHeader,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionStateLog } from 'dsh-invest-executor-session';
import type {
  ApprovalLog,
  ExecutorSessionSnapshotLog,
  FillLog,
  OrderLog,
  ReconcileLog,
} from 'dsh-invest-executor-session-projection';
import { decimalString } from './snapshot-map.ts';
import {
  createExecutorSessionView,
  type ActionListingWithCapabilities,
  type ExecutorSessionStatus,
  type ExecutorSessionView,
  type ProjectedApproval,
  type ProjectedFill,
  type ProjectedOrder,
  type ProjectedReconcile,
  type ProjectedSession,
} from './view.ts';

/**
 * v2 的四个状态是 v1 六个状态的子集，因此映射是全等映射；写成显式表是为了让
 * 「v2 新增状态」在编译期就暴露（缺键即错误），而不是静默漏进 v1 的 wire。
 */
const STATUS_V1: Readonly<Record<ExecutorSessionStateLog, ExecutorSessionStatus>> = {
  created: 'created',
  running: 'running',
  stopped: 'stopped',
  failed: 'failed',
};

const DEFAULT_SCHEDULE: ClockSchedule = Object.freeze({
  kind: 'every',
  everyMs: DEFAULT_CLOCK_EVERY_MS,
});

function plainRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * v2 的调度事实在 `policies.scheduler.value`，形状与 v1 `ClockSchedule` 相同。
 *
 * 读不到（缺失或坏值）与表达不了（日历式 daily/weekly）都降级成默认周期，而不是抛错：
 * policy 值是日志里的历史事实，读会话不该因为它坏掉；把日历折成 cron 是宿主 header
 * 构造器的职责，本包不能 import 核心插件，这里不去猜。
 */
function scheduleFromHeaderLog(header: ExecutorSessionHeaderLog): ClockSchedule {
  const value = plainRecord(header.policies['scheduler']?.value);
  if (value === undefined) return DEFAULT_SCHEDULE;
  try {
    // cron 必须带时区：policy 省略时用 header 自己的 timezone，与宿主的 attach 口径一致。
    const candidate = value['kind'] === 'cron' && value['timeZone'] === undefined
      ? { ...value, timeZone: header.timezone }
      : value;
    return parseClockSchedule(candidate);
  } catch {
    return DEFAULT_SCHEDULE;
  }
}

/** 同上：policy 缺 mode 或不是字符串时用 v1 的宽松默认值，而不是空串。 */
function riskModeFromHeaderLog(header: ExecutorSessionHeaderLog): string {
  const mode = plainRecord(header.policies['risk']?.value)?.['mode'];
  return typeof mode === 'string' && mode !== '' ? mode : 'full-access';
}

function executorsFromAccounts(
  accounts: readonly ComposedAccountLog[],
): ExecutorSessionHeader['compose']['executors'] {
  return accounts.map((account) => ({
    executorId: account.executorId,
    pluginId: account.pluginId,
    kind: account.kind,
    mode: account.mode,
    accountId: account.accountId,
    venue: account.venue,
    accountRef: account.accountRef,
  }));
}

/**
 * v2 header 没有 origin：v1 的 origin 是出生身份的展示字段，而在 v2 里身份落在
 * `by` 与生命周期事件上。adapter 一律报 human，避免把入口身份误当成会话来源。
 */
export function headerV1FromLog(header: ExecutorSessionHeaderLog): ExecutorSessionHeader {
  return {
    type: 'executor-session',
    version: 1,
    executorSessionId: header.sessionId,
    createdAt: header.createdAt,
    origin: 'human',
    clock: { schedule: scheduleFromHeaderLog(header) },
    compose: { executors: executorsFromAccounts(header.accounts) },
    risk: { mode: riskModeFromHeaderLog(header), limits: {} },
  };
}

/** 快照里的 local/venue 是 opaque JSON；diff 列只画文本，对象就摊成 JSON。 */
function displayText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function orderFromLog(order: OrderLog): ProjectedOrder {
  // orderId 与 venueOrderId 在 v2 都是交易所侧单号；v1 只需要展示用的那一列。
  const venueOrderId = order.venueOrderId ?? order.orderId;
  return {
    clientOrderId: order.clientOrderId,
    executorId: order.executorId ?? '',
    accountId: order.accountId ?? '',
    // v2 的 order 事件只带自己那部分字段；缺 mode 时沿用 v1 的 paper 缺省（与
    // snapshot-map 里 approvalOrderView 的兜底同一个假设），不冒充成 live。
    mode: order.mode ?? 'paper',
    status: order.status,
    qty: decimalString(order.qty),
    price: decimalString(order.price),
    ...(order.filledQty === undefined || order.filledQty === 0 ? {} : { filledQty: decimalString(order.filledQty) }),
    // orderId 与 venueOrderId 在 v2 都是交易所侧单号；v1 只需要展示用的那一列。
    ...(venueOrderId === undefined ? {} : { venueOrderId }),
    ...(order.instrument === undefined ? {} : { instrument: order.instrument }),
    ...(order.side === undefined ? {} : { side: order.side }),
    ...(order.orderType === undefined ? {} : { orderType: order.orderType }),
    ...(order.reduceOnly === undefined ? {} : { reduceOnly: order.reduceOnly }),
    ...(order.leverage === undefined ? {} : { leverage: order.leverage }),
    ...(order.source === undefined ? {} : { source: order.source }),
  };
}

function fillFromLog(fill: FillLog): ProjectedFill {
  return {
    fillId: fill.fillId,
    orderId: fill.orderId,
    executorId: fill.executorId ?? '',
    accountId: fill.accountId ?? '',
    mode: fill.mode ?? 'paper',
    qty: decimalString(fill.qty),
    price: decimalString(fill.price),
    ...(fill.fee === undefined ? {} : { fee: decimalString(fill.fee) }),
    source: fill.source,
    // v2 行只记 asOfSeq，不记事件时间；v1 的 time 缺失比拿 seq 冒充时间诚实。
    seq: fill.asOfSeq,
  };
}

/**
 * v2 approval 只记 approvalId/actionId/policyId/dueAt，没有 target、order、notional：
 * 目标写在被审的 `action/call` 里，而 v2 快照不保留 action 目录。这里报 compose 而不是
 * 编一个 executor，view 侧就不会把它当某台执行器的审批去路由。
 */
function approvalFromLog(approval: ApprovalLog): ProjectedApproval {
  const decided = approval.status === 'approved' || approval.status === 'rejected';
  /*
   * v1 的 approval 没有 withdrawn 终态。映射成 rejected 是有意的：withdrawn 的审批
   * 永远不会再被决定，留在 pending 会让 `portfolio.pendingApprovals` 一直多算一笔；
   * 具体是撤回还是驳回仍由 decisionSource 保留（供 UI 区分文案）。
   */
  const outcome = decided
    ? approval.status
    : approval.status === 'withdrawn' ? 'rejected' : undefined;
  // v2 的 by 就是 v1 的 decisionSource（policy/human/timeout）；撤回时没有决定者枚举，
  // 只保留 withdrawn 这个来源，by 的原话落到 decidedBy。
  const decisionSource = approval.status === 'withdrawn'
    ? 'withdrawn'
    : approval.status === 'pending' ? undefined : approval.by;
  return {
    actionId: approval.actionId,
    target: { kind: 'compose' },
    deadline: approval.dueAt,
    policy: approval.policyId,
    ...(approval.reason === undefined ? {} : { reason: approval.reason }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(approval.by === undefined ? {} : { decidedBy: approval.by }),
    ...(decisionSource === undefined ? {} : { decisionSource }),
  };
}

/**
 * v2 的 drift 行按 driftId + policy 记，事件里的 executorId/accountId 不进投影，
 * 所以这里没有账户可归；diff 有字段/本地值/交易所值之一就出一行，全空则不出空行。
 */
function reconcileFromLog(row: ReconcileLog): ProjectedReconcile {
  const local = displayText(row.local);
  const external = displayText(row.venue);
  const field = row.field ?? row.class ?? '';
  return {
    status: row.status,
    executorId: '',
    accountId: '',
    diff: field === '' && local === '' && external === '' ? [] : [{ field, local, external }],
    ...(row.resolvedBy === undefined ? {} : { resolvedBy: row.resolvedBy }),
    seq: row.asOfSeq,
  };
}

/**
 * v2 快照 → v1 `ProjectedSession`。
 *
 * `link` 取 `agents[0]`：v2 的 link 是一组打开着的 agent session，而 v1 view 只画一条。
 * inbox/accounts/positions 刻意留空 —— v2 没有 action 目录，账户余额与持仓在 v2 是
 * `book/snapshot` 的不透明 JSON，typed 持仓属于后续 v2 账号模型（Task 5），不在适配层猜。
 */
export function projectedSessionFromLog(snapshot: ExecutorSessionSnapshotLog): ProjectedSession {
  const agent = snapshot.agents[0];
  return {
    asOfSeq: snapshot.asOfSeq,
    link: agent === undefined ? { status: 'none' } : { status: 'linked', sessionId: agent },
    clock: undefined,
    inbox: [],
    orders: Object.values(snapshot.orders).map(orderFromLog),
    fills: Object.values(snapshot.fills).map(fillFromLog),
    positions: [],
    accounts: [],
    approvals: snapshot.approvals.map(approvalFromLog),
    reconcile: snapshot.reconcile.map(reconcileFromLog),
    portfolio: undefined,
  };
}

export interface ExecutorSessionViewFromLogInput {
  readonly executorSessionId: string;
  readonly header: ExecutorSessionHeaderLog;
  readonly snapshot: ExecutorSessionSnapshotLog;
  /** action 目录（v1 形状）仍由调用方给；v2 快照本身不保留 action。 */
  readonly actions?: readonly ActionListingWithCapabilities[];
  readonly now: number;
  /** 缺省取快照里的 title；都没有就空串，不拿会话 id 冒充标题。 */
  readonly title?: string;
}

/** v1 view 的 v2 入口：header/快照各自映射后交给同一个 builder，不复制视图逻辑。 */
export function createExecutorSessionViewFromLog(
  input: ExecutorSessionViewFromLogInput,
): ExecutorSessionView {
  return createExecutorSessionView({
    executorSessionId: input.executorSessionId,
    header: headerV1FromLog(input.header),
    title: input.title ?? input.snapshot.title ?? '',
    status: STATUS_V1[input.snapshot.state],
    asOfSeq: input.snapshot.asOfSeq,
    actions: input.actions ?? [],
    snapshot: projectedSessionFromLog(input.snapshot),
    now: input.now,
  });
}
