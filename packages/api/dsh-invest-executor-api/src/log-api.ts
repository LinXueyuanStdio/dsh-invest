/**
 * v2 日志 → `ExecutorSessionApi` 的读取面。
 *
 * 分工与 v1 `api.ts` 相同：本包只读 header 与事件，fold 交给投影包。v2 的差别全在形状上 ——
 * 折的是 `projectExecutorSessionLog`，wire 适配是 `log-view.ts`，所以这里只剩三件事：
 * 读全量日志、按 `lastSeq` 缓存重放、把快照包成 v1 wire 形状的 view。
 *
 * 三处刻意的降级（都在报告里记了）：
 * - v2 没有 `turn/*`、`clock/*` 事件，所以 `turns` 恒为空、`clock` 是 view 的 idle 缺省；
 *   `selectHistoryPage` 的 Turn 边界游走不会触发，一页 = `beforeSeq` 之前的全部事件。
 *   v2 自己的分页口径属于后续任务，这里不拿 v1 的事件名假装有边界。
 * - 增量帧（view/patch）不实现：v2 的 activity 窗口就是全量日志，live 有变化时发一帧
 *   `view/replace`。`fromSeq` 因此只做合法性校验。
 * - 集合面（list/create/stop/link/unlink）不实现：本任务的 source seam 只有 `get`，
 *   而 create 的入参是 v1 header，v1→v2 的 header 构造属于宿主。
 *
 * @module dsh-invest-executor-api/log-api
 */

import type { ActionCall } from 'dsh-invest-executor';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import type {
  ExecutorEvent,
  ExecutorEventLog,
  ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import { projectExecutorSessionLog } from 'dsh-invest-executor-session-projection';
import type { ExecutorSessionApi } from './api.ts';
import {
  selectHistoryPage,
  type ExecutorHistoryPage,
  type ExecutorHistoryRequest,
  type SelectedHistoryPage,
} from './history.ts';
import type { ExecutorChatBaseline, ExecutorProjectionsBaseline } from './journal.ts';
import { createExecutorSessionViewFromLog } from './log-view.ts';
import {
  ExecutorApiError,
  type ActionListingWithCapabilities,
  type ActivityEventView,
  type ExecutorHistoryWindow,
  type ExecutorSessionView,
} from './view.ts';

/** 一条只读的 v2 会话记录。`events()` 是全量日志，reader 不提供增量窗口。 */
export interface ExecutorSessionRecordLog {
  readonly id: string;
  readonly header: ExecutorSessionHeaderLog;
  events(): AsyncIterable<ExecutorEventLog>;
  /** 日志当前末尾 seq（空日志为 0）；缺了它 live 模式无法判断要不要重读。 */
  lastSeq(): number;
}

export interface ExecutorSessionSourceLog {
  get(executorSessionId: string): Promise<ExecutorSessionRecordLog | undefined>;
}

export interface ExecutorApiOptionsLog {
  readonly bridge: ExecutorBridge;
  readonly sessions: ExecutorSessionSourceLog;
  readonly now?: () => number;
  /** 打开后持续轮询新事件；缺省 false（一次性回放，测试与只读导出用）。 */
  readonly live?: boolean;
  /** live 模式的轮询间隔。 */
  readonly pollMs?: number;
}

const DEFAULT_POLL_MS = 500;

/**
 * activity 的展示白名单。规则与 v1 相同：只放标量，`args` / `data` / `value` /
 * `definition` / `evidence` / `local` / `venue` 这类不透明载荷一律不上 wire ——
 * `action/call` 的 args 可以带凭据，转发原始 payload 就是把秘密送到浏览器。
 *
 * 字段名取 v1 白名单与 v2 载荷的并集：v2 换掉了几个名字（approval 是 policyId/dueAt，
 * 调度器是 nextAt/lastTickAt），但 UI 侧的展示字段（status/reason/actionId/instrument…）
 * 仍是同一批。
 */
const ACTIVITY_KEYS_Log = [
  'actionId', 'name', 'actor', 'admission', 'status', 'verdict', 'reason', 'rationale',
  'policyId', 'policyVersion', 'dueAt', 'deadline',
  'executorId', 'accountId', 'mode', 'instrument', 'qty', 'price', 'fee', 'avg',
  'clientOrderId', 'orderId', 'venueOrderId', 'fillId', 'source', 'requestId', 'latencyMs',
  'code', 'retryable', 'text', 'message', 'title', 'cause', 'decision',
  'agentSessionId', 'agentSeq', 'cycleId', 'triggerId', 'fireId', 'watchId', 'driftId',
  'injectionId', 'subscriptionId', 'approvalId', 'reconcileId', 'messageId', 'occurrenceKey',
  'kind', 'severity', 'scope', 'outcome', 'by', 'latched', 'ok', 'side', 'orderType', 'reduceOnly',
  'version', 'revision', 'round', 'method', 'error', 'digest', 'previousOwner',
  'from', 'to', 'gapMs', 'lateMs', 'scheduledAt', 'expectedAt', 'lastTickAt', 'nextAt',
  'coalescedCount', 'pendingCount', 'barCount', 'currency', 'equity', 'cash',
  'turn', 'step',
] as const;

function activityDataLog(data: unknown): unknown {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
  const source = data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ACTIVITY_KEYS_Log) {
    const value = source[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  }
  const target = source['target'];
  if (target !== null && typeof target === 'object' && !Array.isArray(target)) {
    const row = target as Record<string, unknown>;
    out['target'] = {
      ...(row['kind'] === 'compose' || row['kind'] === 'executor' ? { kind: row['kind'] } : {}),
      ...(typeof row['executorId'] === 'string' ? { executorId: row['executorId'] } : {}),
      ...(typeof row['accountId'] === 'string' ? { accountId: row['accountId'] } : {}),
    };
  }
  return out;
}

/** v2 信封的时间字段叫 `at`，wire 上的 activity 仍叫 `time`。 */
function activityOf(event: ExecutorEventLog): ActivityEventView {
  return { seq: event.seq, time: event.at, type: event.type, data: activityDataLog(event.data) };
}

/**
 * `selectHistoryPage` 只读 `seq` 与 `type`（找 Turn/clock 边界）。v2 事件没有 v1 的
 * payload 字段，按读取面传进去即可；不要为了通过类型检查去伪造一条 v1 事件。
 */
function asV1ReadView(events: readonly ExecutorEventLog[]): readonly ExecutorEvent[] {
  return events as unknown as readonly ExecutorEvent[];
}

/** 反过来取回窗口里的 v2 事件：`selectHistoryPage` 只过滤不重建对象，顺序与引用都还在。 */
function selectedEventsLog(page: SelectedHistoryPage): readonly ExecutorEventLog[] {
  return page.events as unknown as readonly ExecutorEventLog[];
}

function historyWindow(page: SelectedHistoryPage): ExecutorHistoryWindow {
  return {
    firstSeq: page.firstSeq,
    hasMore: page.hasMore,
    totalEvents: page.totalEvents,
    loadedEvents: page.events.length,
  };
}

/**
 * v2 没有 Turn/action 锚点，页基线只能报「没有开着的轮次与动作」。字段仍然给全，
 * 是为了让 chat 侧拿到一个确定的形状而不是靠缺省值猜。
 */
function emptyChatBaseline(asOfSeq: number): ExecutorChatBaseline {
  return {
    projectionAsOfSeq: asOfSeq,
    turns: [],
    openTurn: null,
    openActions: [],
    openOrders: [],
    activeApprovals: [],
  };
}

function projectionsOf(view: ExecutorSessionView): ExecutorProjectionsBaseline {
  const { activity: _activity, history: _history, turns: _turns, ...rest } = view;
  return rest;
}

/**
 * 缓存 view 里唯一随时间变化的字段是审批倒计时；命中缓存时按当前时刻重算，
 * 否则用户打开页面后倒计时会停在第一次 fold 的时刻。
 */
function refreshApprovalCountdown(view: ExecutorSessionView, now: number): ExecutorSessionView {
  if (view.approvals.length === 0) return view;
  return {
    ...view,
    approvals: view.approvals.map((approval) => ({
      ...approval,
      remainingMs: approval.outcome === undefined && approval.deadline !== undefined
        ? Math.max(0, approval.deadline - now)
        : 0,
    })),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

interface SessionReplayLog {
  /** 读日志时观测到的末尾 seq；它也决定 live 轮询能否复用这次重放。 */
  readonly lastSeq: number;
  readonly events: readonly ExecutorEventLog[];
  /** 不含 activity/history 的基础 view；缓存后每个窗口各自拼装。 */
  view?: ExecutorSessionView;
  /** action 目录签名；目录热更新时只重建 view，不重读日志。 */
  viewActionsKey?: string;
}

/** 会话缓存上限；长跑宿主里按会话数增长，必须有界。 */
const MAX_SESSION_REPLAYS = 64;

export function createExecutorSessionApiLog(options: ExecutorApiOptionsLog): ExecutorSessionApi {
  const now = options.now ?? Date.now;
  /*
   * 与 v1 同一条缓存规则：以 `record.lastSeq()` 当键。seq 没动就复用上一次的全量读取与
   * fold —— snapshot 每个前端轮询都会调一次，没有它每次都要 O(n) 重读。
   */
  const replays = new Map<string, SessionReplayLog>();

  const replayOf = async (record: ExecutorSessionRecordLog): Promise<SessionReplayLog> => {
    const lastSeq = record.lastSeq();
    const cached = replays.get(record.id);
    if (cached !== undefined && cached.lastSeq === lastSeq) {
      // 命中即刷新 LRU 位置。
      replays.delete(record.id);
      replays.set(record.id, cached);
      return cached;
    }
    const events: ExecutorEventLog[] = [];
    for await (const event of record.events()) events.push(event);
    /*
     * 读的过程中日志可能已经追到 lastSeq 之后；按两者的较大值存键，否则下一次会用
     * 一个过时的键把新鲜的重放判成过期。
     */
    const entry: SessionReplayLog = { lastSeq: Math.max(lastSeq, events.at(-1)?.seq ?? 0), events };
    replays.set(record.id, entry);
    while (replays.size > MAX_SESSION_REPLAYS) {
      const oldest = replays.keys().next().value;
      if (oldest === undefined) break;
      replays.delete(oldest);
    }
    return entry;
  };

  const baseViewOf = (record: ExecutorSessionRecordLog, replay: SessionReplayLog): ExecutorSessionView => {
    const actions = options.bridge.listActions() as readonly ActionListingWithCapabilities[];
    const actionsKey = JSON.stringify(actions);
    if (replay.view === undefined || replay.viewActionsKey !== actionsKey) {
      replay.view = createExecutorSessionViewFromLog({
        executorSessionId: record.id,
        header: record.header,
        snapshot: projectExecutorSessionLog(replay.events),
        actions,
        now: now(),
      });
      replay.viewActionsKey = actionsKey;
    }
    return replay.view;
  };

  /** 基础 view 是缓存对象，交出去之前断开引用，再把本次窗口的 activity/history 拼上。 */
  const windowViewOf = (
    record: ExecutorSessionRecordLog,
    replay: SessionReplayLog,
    page: SelectedHistoryPage,
  ): ExecutorSessionView => ({
    ...structuredClone(refreshApprovalCountdown(baseViewOf(record, replay), now())),
    activity: selectedEventsLog(page).map(activityOf),
    history: historyWindow(page),
  });

  const tailPage = (events: readonly ExecutorEventLog[]): SelectedHistoryPage => {
    const end = events.at(-1)?.seq ?? 0;
    return selectHistoryPage(asV1ReadView(events), { beforeSeq: end + 1, throughSeq: end });
  };

  return {
    async snapshot(executorSessionId, request) {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const replay = await replayOf(record);
      const end = replay.events.at(-1)?.seq ?? 0;
      const page = selectHistoryPage(asV1ReadView(replay.events), {
        beforeSeq: request?.beforeSeq ?? end + 1,
        throughSeq: request?.throughSeq ?? end,
        ...(request === undefined ? {} : request),
      });
      return windowViewOf(record, replay, page);
    },
    async history(executorSessionId, request): Promise<ExecutorHistoryPage> {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const replay = await replayOf(record);
      const page = selectHistoryPage(asV1ReadView(replay.events), request);
      return {
        ...historyWindow(page),
        asOfSeq: page.asOfSeq,
        activity: selectedEventsLog(page).map(activityOf),
        chatBaseline: emptyChatBaseline(page.asOfSeq),
      };
    },
    async submit(_executorSessionId, call: ActionCall): Promise<BridgeResult> {
      // 与 v1 同一条边界：提交只经 Bridge，不查会话、不写 inbox。
      return options.bridge.submit(call);
    },
    async *journal(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      let replay = await replayOf(record);
      const page = tailPage(replay.events);
      let cursor = page.events.at(-1)?.seq ?? 0;
      yield {
        type: 'opened',
        cursor,
        entries: selectedEventsLog(page).map(activityOf),
        hasMore: page.hasMore,
        projections: projectionsOf(baseViewOf(record, replay)),
        chatBaseline: emptyChatBaseline(page.asOfSeq),
      };
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
      for (;;) {
        await sleep(pollMs);
        let next: SessionReplayLog;
        try {
          next = await replayOf(record);
        } catch {
          continue;
        }
        // 缓存命中 = lastSeq 没动，没有新事件可发。
        if (next === replay) continue;
        replay = next;
        for (const event of next.events) {
          if (event.seq <= cursor) continue;
          cursor = event.seq;
          yield { type: 'entry', entry: activityOf(event) };
        }
      }
    },
    async *eventStream(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) {
        throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      }
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      let replay = await replayOf(record);
      /*
       * 首帧是整份 view/replace，不是增量：v2 的 activity 窗口就是全量日志，而投影必须看
       * 全量才能有 title/orders/approvals。客户端拿到它即完成一次整体替换。
       */
      yield { seq: replay.events.at(-1)?.seq ?? 0, type: 'view/replace', view: windowViewOf(record, replay, tailPage(replay.events)) };
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
      for (;;) {
        await sleep(pollMs);
        let next: SessionReplayLog;
        try {
          next = await replayOf(record);
        } catch {
          continue;
        }
        // 缓存命中 = lastSeq 没动，没有新事件可发。
        if (next === replay) continue;
        replay = next;
        yield { seq: replay.events.at(-1)?.seq ?? 0, type: 'view/replace', view: windowViewOf(record, replay, tailPage(replay.events)) };
      }
    },
  };
}
