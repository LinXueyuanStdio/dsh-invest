/**
 * executor session 的读取面：读日志 → 投影 + view → wire。
 *
 * 本包只读 header 与事件，不 append、不落盘；`submit` 也只经 Bridge。
 * 进程内按 `id + lastSeq` 缓存重放结果，日志一变就重读。
 */
import type { ActionCall } from 'dsh-invest-executor';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import {
  ExecutorApiError,
  createExecutorSessionView,
  type ActionListingWithCapabilities,
  type ActivityEventView,
  type ExecutorHistoryWindow,
  type ExecutorReconcileReport,
  type ExecutorSessionCreateInput,
  type ExecutorSessionSummaryView,
  type ExecutorSessionView,
} from './view.ts';
import { selectHistoryPage, type ExecutorHistoryPage, type ExecutorHistoryRequest, type SelectedHistoryPage } from './history.ts';
import { turnsOf } from './turn-outline.ts';
import { buildExecutorChatBaseline } from './chat-baseline.ts';
import type { ExecutorChatBaseline, ExecutorJournalFrame, ExecutorProjectionsBaseline } from './journal.ts';
import type { ExecutorSessionRecord, ExecutorSessionSource } from './source.ts';

export type ExecutorViewEvent =
  | { readonly seq: number; readonly type: 'view/replace'; readonly view: ExecutorSessionView }
  | { readonly seq: number; readonly type: 'view/patch'; readonly patch: Partial<ExecutorSessionView> };

export interface ExecutorSessionApi {
  snapshot(executorSessionId: string, request?: ExecutorHistoryRequest): Promise<ExecutorSessionView>;
  history(executorSessionId: string, request: ExecutorHistoryRequest): Promise<ExecutorHistoryPage>;
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>;
  eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent>;
  journal(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorJournalFrame>;
  /** 集合面；缺省表示这个部署不提供列表/创建。 */
  list?(): Promise<readonly ExecutorSessionSummaryView[]>;
  create?(input: ExecutorSessionCreateInput): Promise<ExecutorSessionView>;
  createBacktest?(input: import('./view.ts').ExecutorBacktestCreateInput): Promise<ExecutorSessionView>;
  stop?(executorSessionId: string): Promise<boolean>;
  reconcile?(executorSessionId: string): Promise<ExecutorReconcileReport>;
  link?(executorSessionId: string, agentSessionId: string): Promise<boolean>;
  /** 省略 agentSessionId = 解除全部；给一个不存在的 id 返回 false。 */
  unlink?(executorSessionId: string, agentSessionId?: string): Promise<boolean>;
}

export interface ExecutorApiOptions {
  readonly bridge: ExecutorBridge;
  readonly sessions: ExecutorSessionSource;
  readonly now?: () => number;
  /** 打开后持续轮询新事件；缺省 false（一次性回放，测试与只读导出用）。 */
  readonly live?: boolean;
  /** live 模式的轮询间隔。 */
  readonly pollMs?: number;
  /** 执行器 id → 自带的市场身份；视图投影时现取，不落盘。 */
  readonly executorMarketTypeOf?: (executorId: string) => string | undefined;
  /** 执行器 id → 记账币；给没有 book 快照的账户兜底 currency。 */
  readonly executorSettleCurrencyOf?: (executorId: string) => string | undefined;
}

const DEFAULT_POLL_MS = 500;

/**
 * activity 的展示白名单。`args` / `data` / `value` / `definition` / `evidence` /
 * `local` / `venue` 这类不透明载荷一律不上 wire —— `action/call` 的 args 可以带凭据。
 */
const ACTIVITY_KEYS = [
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
] as const;

function activityData(data: unknown): unknown {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
  const source = data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ACTIVITY_KEYS) {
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

function activityOf(event: ExecutorEvent): ActivityEventView {
  return { seq: event.seq, time: event.at, type: event.type, data: activityData(event.data) };
}

function historyWindow(page: SelectedHistoryPage): ExecutorHistoryWindow {
  return {
    firstSeq: page.firstSeq,
    hasMore: page.hasMore,
    totalEvents: page.totalEvents,
    loadedEvents: page.events.length,
  };
}

function projectionsOf(view: ExecutorSessionView): ExecutorProjectionsBaseline {
  const { activity: _activity, history: _history, turns: _turns, ...rest } = view;
  return rest;
}

/** 缓存 view 的审批倒计时要按当前时刻重算，否则会停在第一次 fold 的时刻。 */
function refreshTimedFields(view: ExecutorSessionView, now: number): ExecutorSessionView {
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

interface SessionReplay {
  readonly lastSeq: number;
  readonly events: readonly ExecutorEvent[];
  view?: ExecutorSessionView;
  viewActionsKey?: string;
}

const MAX_SESSION_REPLAYS = 64;

/** 只带顶层变化的 section；深度比较用 JSON，view 是纯数据。 */
function patchOf(previous: ExecutorSessionView, next: ExecutorSessionView): Partial<ExecutorSessionView> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next) as Array<keyof ExecutorSessionView>) {
    if (JSON.stringify(previous[key]) === JSON.stringify(next[key])) continue;
    patch[key] = next[key];
  }
  return patch as Partial<ExecutorSessionView>;
}

export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi {
  const now = options.now ?? Date.now;
  const replays = new Map<string, SessionReplay>();

  const replayOf = async (record: ExecutorSessionRecord): Promise<SessionReplay> => {
    const lastSeq = record.lastSeq?.();
    if (lastSeq !== undefined) {
      const cached = replays.get(record.id);
      if (cached !== undefined && cached.lastSeq === lastSeq) {
        replays.delete(record.id);
        replays.set(record.id, cached);
        return cached;
      }
    }
    const events: ExecutorEvent[] = [];
    for await (const event of record.events({ fromSeq: 0 })) events.push(event);
    const entry: SessionReplay = { lastSeq: Math.max(lastSeq ?? 0, events.at(-1)?.seq ?? 0), events };
    if (lastSeq !== undefined) {
      replays.set(record.id, entry);
      while (replays.size > MAX_SESSION_REPLAYS) {
        const oldest = replays.keys().next().value;
        if (oldest === undefined) break;
        replays.delete(oldest);
      }
    }
    return entry;
  };

  const baseViewOf = (record: ExecutorSessionRecord, replay: SessionReplay): ExecutorSessionView => {
    const actions = options.bridge.listActions() as readonly ActionListingWithCapabilities[];
    const actionsKey = JSON.stringify(actions);
    if (replay.view === undefined || replay.viewActionsKey !== actionsKey) {
      replay.view = createExecutorSessionView({
        executorSessionId: record.id,
        header: record.header,
        // header 的出生名单不在事件里：不传的话，「agent 刚 create、还没写 link 事件」这段
        // 会被读成「未连接」，而写侧（service 的闸门）早就把它当成已连接的会话。
        snapshot: projectExecutorSession(replay.events, { agents: record.header.agents }),
        events: replay.events,
        actions,
        now: now(),
        turns: turnsOf(replay.events),
        ...(options.executorMarketTypeOf === undefined ? {} : { executorMarketTypeOf: options.executorMarketTypeOf }),
        ...(options.executorSettleCurrencyOf === undefined ? {} : { executorSettleCurrencyOf: options.executorSettleCurrencyOf }),
      });
      replay.viewActionsKey = actionsKey;
    }
    return replay.view;
  };

  const windowViewOf = (
    record: ExecutorSessionRecord,
    replay: SessionReplay,
    page: SelectedHistoryPage,
  ): ExecutorSessionView => ({
    ...structuredClone(refreshTimedFields(baseViewOf(record, replay), now())),
    activity: page.events.map(activityOf),
    history: historyWindow(page),
  });

  const tailPage = (events: readonly ExecutorEvent[]): SelectedHistoryPage => {
    const end = events.at(-1)?.seq ?? 0;
    return selectHistoryPage(events, { beforeSeq: end + 1, throughSeq: end });
  };

  const baselineOf = (events: readonly ExecutorEvent[], asOfSeq: number): ExecutorChatBaseline =>
    buildExecutorChatBaseline(events, asOfSeq);

  return {
    async snapshot(executorSessionId, request) {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const replay = await replayOf(record);
      const end = replay.events.at(-1)?.seq ?? 0;
      const page = selectHistoryPage(replay.events, {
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
      const page = selectHistoryPage(replay.events, request);
      return {
        ...historyWindow(page),
        asOfSeq: page.asOfSeq,
        activity: page.events.map(activityOf),
        chatBaseline: baselineOf(replay.events, page.asOfSeq),
      };
    },

    async submit(_executorSessionId, call): Promise<BridgeResult> {
      return options.bridge.submit(call);
    },

    async *journal(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const all = (await replayOf(record)).events;
      const eof = all.at(-1)?.seq ?? 0;
      // 页尾 baseline：客户端先渲染这一页，再按 entry 追增量。
      const tail = selectHistoryPage(all, { beforeSeq: eof + 1, throughSeq: eof });
      let cursor = tail.events.at(-1)?.seq ?? 0;
      const view = {
        ...structuredClone(refreshTimedFields(baseViewOf(record, await replayOf(record)), now())),
        activity: tail.events.map(activityOf),
        history: historyWindow(tail),
      };
      yield {
        type: 'opened',
        cursor,
        entries: tail.events.map(activityOf),
        hasMore: tail.hasMore,
        projections: projectionsOf(view),
        chatBaseline: baselineOf(all, eof),
      };
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
      for (;;) {
        await sleep(pollMs);
        let next: SessionReplay;
        try {
          next = await replayOf(record);
        } catch {
          continue;
        }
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
      let view = windowViewOf(record, replay, tailPage(replay.events));
      yield { seq: replay.events.at(-1)?.seq ?? 0, type: 'view/replace', view };
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
      for (;;) {
        await sleep(pollMs);
        let next: SessionReplay;
        try {
          next = await replayOf(record);
        } catch {
          continue;
        }
        if (next === replay) continue;
        replay = next;
        const nextView = windowViewOf(record, replay, tailPage(replay.events));
        const patch = patchOf(view, nextView);
        view = nextView;
        const keys = Object.keys(patch);
        if (keys.length === 0) continue;
        // 变化太大时整帧替换比一条大 patch 更便宜；小变化才走 patch。
        if (keys.length > 8) {
          yield { seq: replay.events.at(-1)?.seq ?? 0, type: 'view/replace', view: nextView };
        } else {
          yield { seq: replay.events.at(-1)?.seq ?? 0, type: 'view/patch', patch };
        }
      }
    },
  };
}
