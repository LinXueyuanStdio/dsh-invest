import type { ActionCall, ActionListing } from 'dsh-invest-executor';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import { groupOf, type ExecutorEvent, type ExecutorEventType, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { ExecutorApiError, createExecutorSessionView, type ActionListingWithCapabilities, type ExecutorHistoryWindow, type ExecutorReconcileReport, type ExecutorSessionCreateInput, type ExecutorSessionSummaryView, type ExecutorSessionView, type ExecutorTurnStatus, type ExecutorTurnView } from './view.ts';
import { toProjectedSession } from './snapshot-map.ts';
import { selectHistoryPage, type ExecutorHistoryPage, type ExecutorHistoryRequest } from './history.ts';
import { turnsOf } from './turn-outline.ts';
import { buildExecutorChatBaseline, extendExecutorChatBaseline } from './chat-baseline.ts';
import type { ExecutorChatBaseline, ExecutorJournalFrame, ExecutorProjectionsBaseline } from './journal.ts';
import { foldStatus, foldTitle, type ExecutorSessionRecord, type ExecutorSessionSource } from './source.ts';

export type ExecutorViewEvent =
  | { readonly seq: number; readonly type: 'view/replace'; readonly view: ExecutorSessionView }
  | { readonly seq: number; readonly type: 'view/patch'; readonly patch: Partial<ExecutorSessionView> };

/**
 * 每个 first-class 组对 view 的影响。没有专属 view 字段的组也必须有条目：
 * 缺一项会让 SSE 在真实日志出现 risk/venue/turn 时直接抛错断开。
 * `activity` 由 eventStream 统一补进每个 patch，所以这里不重复列。
 */
export const PATCH_SECTIONS: Readonly<Record<string, readonly (keyof ExecutorSessionView)[]>> = {
  session: ['status'],
  link: [],
  turn: ['turns'],
  step: [],
  clock: ['clock'],
  market: [],
  action: ['actions', 'inbox', 'approvals'],
  risk: ['approvals'],
  venue: [],
  order: ['orders', 'portfolio'],
  fill: ['fills', 'orders', 'positions', 'portfolio'],
  position: ['positions', 'portfolio'],
  account: ['accounts', 'portfolio'],
  reconcile: ['reconcile'],
  error: [],
  title: ['title'],
};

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
  pause?(executorSessionId: string): Promise<boolean>;
  resume?(executorSessionId: string): Promise<boolean>;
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
}

const ACTIVITY_KEYS = [
  'actionId', 'name', 'actor', 'admission', 'status', 'verdict', 'reason', 'policy', 'deadline',
  'executorId', 'accountId', 'mode', 'instrument', 'qty', 'price', 'fee', 'clientOrderId', 'orderId',
  'fillId', 'source', 'requestId', 'latencyMs', 'code', 'retryable', 'text', 'turn', 'step', 'cause',
  'coalescedCount', 'barCount', 'pendingCount', 'currency', 'equity', 'cash', 'avg',
] as const;

/** activity 是 view model：只保留展示所需的标量，绝不把原始 args/整条日志放上 wire。 */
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

function activityOf(event: ExecutorEvent): { seq: number; time: number; type: string; data: unknown } {
  return { seq: event.seq, time: event.time, type: event.type, data: activityData(event.data) };
}


function buildSessionView(input: {
  header: ExecutorSessionHeader;
  events: readonly ExecutorEvent[];
  activityEvents?: readonly ExecutorEvent[];
  history?: ExecutorHistoryWindow;
  actions: readonly ActionListing[];
  now: number;
}): ExecutorSessionView {
  const snapshot = projectExecutorSession(input.events);
  const eventTimes = new Map(input.events.map((event) => [event.seq, event.time]));
  const activity = input.activityEvents ?? input.events;
  return createExecutorSessionView({
    executorSessionId: input.header.executorSessionId,
    header: input.header,
    title: foldTitle(input.events),
    status: foldStatus(input.events),
    asOfSeq: snapshot.asOfSeq,
    actions: input.actions as readonly ActionListingWithCapabilities[],
    snapshot: toProjectedSession(snapshot, input.header, { eventTimes }),
    now: input.now,
    activity: activity.map(activityOf),
    turns: turnsOf(input.events),
    ...(input.history === undefined ? {} : { history: input.history }),
  });
}

function historyWindow(page: ReturnType<typeof selectHistoryPage>): ExecutorHistoryWindow {
  return {
    firstSeq: page.firstSeq,
    hasMore: page.hasMore,
    totalEvents: page.totalEvents,
    loadedEvents: page.events.length,
  };
}

function historyPageOf(page: ReturnType<typeof selectHistoryPage>, baseline: ExecutorChatBaseline): ExecutorHistoryPage {
  return {
    ...historyWindow(page),
    asOfSeq: page.asOfSeq,
    activity: page.events.map(activityOf),
    chatBaseline: baseline,
  };
}

interface SessionReplay {
  readonly lastSeq: number | undefined;
  readonly events: readonly ExecutorEvent[];
  view?: ExecutorSessionView;
  /** 缓存 view 对应的 action 目录签名；目录热更新时只重建 view，不重读 events。 */
  viewActionsKey?: string;
  /** Bounded per-session Chat baseline cache; replay replacement invalidates it. */
  baselines?: Map<number, ExecutorChatBaseline>;
}

/** 会话缓存最多保留多少条；长跑宿主里按会话数增长，必须有上限。 */
const MAX_SESSION_REPLAYS = 64;

/**
 * 缓存 view 里唯一随时间变化的字段是审批倒计时。命中缓存时按当前时刻重算，
 * 避免用户打开页面后倒计时停在第一次 fold 的时刻。
 */
function refreshTimedFields(view: ExecutorSessionView, now: number): ExecutorSessionView {
  if (view.approvals.length === 0) return view;
  return {
    ...view,
    approvals: view.approvals.map((approval) => ({
      ...approval,
      remainingMs: approval.outcome === undefined && approval.deadline !== undefined ? Math.max(0, approval.deadline - now) : 0,
    })),
  };
}

function projectionsOf(view: ExecutorSessionView): ExecutorProjectionsBaseline {
  const { activity: _activity, history: _history, turns: _turns, ...rest } = view;
  return rest;
}

export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi {
  const now = options.now ?? Date.now;
  /*
   * 长会话的初次打开要 O(n) 读全量日志再 O(n) fold，而日志只在尾部追加。
   * 以 record.lastSeq() 当缓存键：seq 没动就复用上次的 events 与 fold 结果；
   * source 不实现 lastSeq 时一律走原来的无缓存路径，不改变旧契约。
   */
  const replays = new Map<string, SessionReplay>();
  const baselineOf = (replay: SessionReplay, asOfSeq: number): ExecutorChatBaseline => {
    replay.baselines ??= new Map();
    const hit = replay.baselines.get(asOfSeq);
    if (hit !== undefined) return hit;
    const checkpointSeq = Math.floor(asOfSeq / 256) * 256;
    let base: ExecutorChatBaseline | undefined;
    if (checkpointSeq > 0) {
      base = replay.baselines.get(checkpointSeq);
      if (base === undefined) {
        base = buildExecutorChatBaseline(replay.events, checkpointSeq);
        replay.baselines.set(checkpointSeq, base);
      }
    }
    const baseline = base === undefined
      ? buildExecutorChatBaseline(replay.events, asOfSeq)
      : extendExecutorChatBaseline(base, replay.events.filter((event) => event.seq > checkpointSeq), asOfSeq);
    replay.baselines.set(asOfSeq, baseline);
    while (replay.baselines.size > 64) {
      const oldest = replay.baselines.keys().next().value;
      if (oldest === undefined) break;
      replay.baselines.delete(oldest);
    }
    return baseline;
  };
  const replayOf = async (record: ExecutorSessionRecord): Promise<SessionReplay> => {
    const lastSeq = record.lastSeq?.();
    if (lastSeq !== undefined) {
      const cached = replays.get(record.id);
      if (cached !== undefined && cached.lastSeq === lastSeq) {
        // 命中即刷新 LRU 位置。
        replays.delete(record.id);
        replays.set(record.id, cached);
        return cached;
      }
    }
    const events: ExecutorEvent[] = [];
    for await (const event of record.events({ fromSeq: 1 })) events.push(event);
    const entry: SessionReplay = { lastSeq, events };
    // 只有能观测到 seq 的 source 才缓存；否则下一次可能已经变了却看不出来。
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
  return {
    async snapshot(executorSessionId, request) {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const actions = options.bridge.listActions();
      const actionsKey = JSON.stringify(actions);
      const replay = await replayOf(record);
      if (replay.view === undefined || replay.viewActionsKey !== actionsKey) {
        replay.view = buildSessionView({
          header: record.header,
          events: replay.events,
          actions,
          now: now(),
        });
        replay.viewActionsKey = actionsKey;
      }
      const end = replay.events.at(-1)?.seq ?? 0;
      const page = selectHistoryPage(replay.events, {
        beforeSeq: request?.beforeSeq ?? end + 1,
        throughSeq: request?.throughSeq ?? end,
        ...(request === undefined ? {} : request),
      });
      // 缓存里的 view 同时被后续命中复用，交给调用方前必须断开引用。
      return {
        ...structuredClone(refreshTimedFields(replay.view, now())),
        activity: page.events.map(activityOf),
        history: historyWindow(page),
      };
    },
    async history(executorSessionId, request) {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const replay = await replayOf(record);
      const page = selectHistoryPage(replay.events, request);
      return historyPageOf(page, baselineOf(replay, page.asOfSeq));
    },
    async submit(_executorSessionId, call) {
      return options.bridge.submit(call);
    },
    async *journal(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const all = (await replayOf(record)).events;
      const end = all.at(-1)?.seq ?? 0;
      const tail = selectHistoryPage(all, { beforeSeq: end + 1, throughSeq: end });
      let cursor = tail.events.at(-1)?.seq ?? 0;
      const view = buildSessionView({
        header: record.header,
        events: all,
        activityEvents: tail.events,
        history: historyWindow(tail),
        actions: options.bridge.listActions(),
        now: now(),
      });
      yield {
        type: 'opened',
        cursor,
        entries: tail.events.map(activityOf),
        hasMore: tail.hasMore,
        projections: projectionsOf(view),
        chatBaseline: baselineOf((await replayOf(record)), end),
      };
      for (const event of all) {
        if (event.seq < fromSeq || event.seq <= cursor) continue;
        cursor = event.seq;
        yield { type: 'entry', entry: activityOf(event) };
      }
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? 500;
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        try {
          for await (const event of record.events({ fromSeq: cursor + 1 })) {
            if (event.seq <= cursor) continue;
            cursor = event.seq;
            yield { type: 'entry', entry: activityOf(event) };
          }
        } catch {
          continue;
        }
      }
    },
    async *eventStream(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) {
        throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      }
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      // 共享的是只读的全量数组；窗口每次连接各自新建，不能跨调用复用。
      const all = (await replayOf(record)).events;
      const initial = selectHistoryPage(all, { beforeSeq: (all.at(-1)?.seq ?? 0) + 1 });
      const loaded: ExecutorEvent[] = [...initial.events];
      let lastSeq = loaded.at(-1)?.seq ?? 0;
      /*
       * 投影必须看全量日志，而 activity 只看本次连接的窗口。不能在 live 轮询里拿
       * `loaded` 当投影输入（它只是尾页，会漏掉更早的订单/持仓），也不能只看
       * `all`（连接后追加的事件永远不会进 title/clock/turns）。
       */
      const projected: ExecutorEvent[] = [...all];
      const fullView = (): ExecutorSessionView => buildSessionView({
        header: record.header,
        events: projected,
        activityEvents: loaded,
        history: historyWindow({ ...initial, firstSeq: loaded[0]?.seq ?? 0, hasMore: (loaded[0]?.seq ?? 1) > 1, totalEvents: projected.at(-1)?.seq ?? 0, events: loaded }),
        actions: options.bridge.listActions(),
        now: now(),
      });
      // The client must receive the tail window even when fromSeq is already
      // beyond the log; no full replay is sent.
      yield { seq: lastSeq, type: 'view/replace', view: fullView() };
      const frameOf = (event: ExecutorEvent): ExecutorViewEvent => {
        loaded.push(event);
        projected.push(event);
        lastSeq = event.seq;
        const view = fullView();
        const sections = PATCH_SECTIONS[groupOf(event.type as ExecutorEventType)];
        if (sections === undefined) throw new Error(`no patch sections for ${event.type}`);
        const patch: Partial<ExecutorSessionView> = {
          asOfSeq: event.seq, activity: view.activity, history: view.history,
        };
        for (const section of sections) {
          (patch as Record<string, unknown>)[section] = view[section];
        }
        return { seq: event.seq, type: 'view/patch', patch };
      };
      for (const event of all) {
        if (event.seq < fromSeq || event.seq <= lastSeq) continue;
        yield frameOf(event);
      }
      /*
       * 一次性回放还是持续跟随，由调用方决定。HTTP SSE 走 live：日志是追加写的，
       * 这里按 pollMs 拉增量；客户端断开时生成器被取消，循环自然结束。
       */
      if (options.live !== true) return;
      const pollMs = options.pollMs ?? 500;
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        let fresh: ExecutorEvent[] = [];
        try {
          const next: ExecutorEvent[] = [];
          for await (const event of record.events({ fromSeq: lastSeq + 1 })) next.push(event);
          fresh = next;
        } catch {
          continue;
        }
        for (const event of fresh) {
          if (event.seq <= lastSeq) continue;
          yield frameOf(event);
        }
      }
    },
  };
}
