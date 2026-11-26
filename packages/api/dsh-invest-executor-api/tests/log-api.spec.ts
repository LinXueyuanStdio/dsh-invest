import { describe, expect, it } from 'vitest';
import {
  assertExecutorLogEvent,
  parseExecutorSessionHeaderLog,
  type ComposedAccountLog,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import type { ExecutorBridge } from 'dsh-invest-executor-bridge';
import type { ActionCall } from 'dsh-invest-executor';
import {
  createExecutorSessionApiLog,
  type ExecutorApiOptionsLog,
  type ExecutorSessionRecordLog,
  type ExecutorSessionSourceLog,
} from '../src/log-api.ts';
import type { ExecutorViewEvent } from '../src/api.ts';
import type { ExecutorJournalFrame } from '../src/journal.ts';
import { bridgeOf, listing } from './fixtures.ts';

const BASE = 1_760_000_000_000;
const SESSION_ID = 'es_v2';

const accounts: readonly ComposedAccountLog[] = [
  {
    executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper',
    venue: 'binance', accountId: 'a-perp', accountRef: 'vault:binance-paper', instruments: ['BTCUSDT'],
  },
  {
    executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live',
    venue: 'longbridge', accountId: 'a-hk', accountRef: 'vault:lb-hk', instruments: ['0700.HK'],
  },
];

function headerLog(): ExecutorSessionHeaderLog {
  // 走格式层 parser，保证 fixture 是宿主真的会写出来的那份 header。
  return parseExecutorSessionHeaderLog({
    v: 2, kind: 'header', sessionId: SESSION_ID, seq: 0, createdAt: 1, by: 'human',
    timezone: 'Asia/Shanghai', restore: 'auto', agents: [], accounts, policies: {}, generation: 1,
  });
}

/** 每条样本都先过 v2 guard：读取面只该收到格式合法的日志。 */
function ev(seq: number, type: string, data: unknown): ExecutorEventLog {
  const event = { v: 2 as const, seq, at: BASE + seq * 1_000, type: type as ExecutorEventLog['type'], data };
  assertExecutorLogEvent(event);
  return event;
}

/**
 * 一份「跑过一轮、停在 stopped」的 v2 日志：标题、agent link、订单、成交、审批各一条，
 * 另有一条带 args 的 action/call（它的 args 绝不能出现在 wire 上）。
 */
const LOG: readonly ExecutorEventLog[] = [
  ev(1, 'session/created', { by: 'human' }),
  ev(2, 'session/started', { by: 'human' }),
  ev(3, 'link/agent-opened', { agentSessionId: 'ag_1', by: 'agent' }),
  ev(4, 'title/title', { title: '多市场组合' }),
  ev(5, 'action/call', {
    actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
    requestId: 'r1', args: { apiSecret: 'do-not-leak', instrument: 'BTCUSDT' },
  }),
  ev(6, 'order/intent', {
    clientOrderId: 'c1', status: 'intent', executorId: 'paper:binance:usdm', accountId: 'a-perp',
    mode: 'paper', instrument: 'BTCUSDT', side: 'buy', orderType: 'limit', qty: 0.05, price: 68_420,
  }),
  ev(7, 'order/ack', { clientOrderId: 'c1', status: 'ack', orderId: 'v-1' }),
  ev(8, 'fill/fill', {
    fillId: 'f1', orderId: 'c1', qty: 0.02, price: 68_400, fee: 0.1, source: 'session',
    executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper',
  }),
  ev(9, 'approval/request', {
    approvalId: 'apr_1', actionId: 'a1', policyId: 'human-approval', dueAt: BASE + 60_000,
  }),
  ev(10, 'session/stopped', { reason: 'user' }),
];

function recordOf(events: readonly ExecutorEventLog[], reads?: { count: number }): ExecutorSessionRecordLog {
  return {
    id: SESSION_ID,
    header: headerLog(),
    events: () => (async function* replay() {
      if (reads !== undefined) reads.count += 1;
      for (const entry of events) yield entry;
    })(),
    lastSeq: () => events.at(-1)?.seq ?? 0,
  };
}

function sourceOf(record: ExecutorSessionRecordLog): ExecutorSessionSourceLog {
  return { get: async (id) => (id === record.id ? record : undefined) };
}

function apiOf(options: Partial<ExecutorApiOptionsLog> & { bridge?: ExecutorBridge } = {}) {
  const bridge = options.bridge ?? bridgeOf([listing()]);
  return createExecutorSessionApiLog({
    bridge,
    sessions: options.sessions ?? sourceOf(recordOf(LOG)),
    now: options.now ?? (() => BASE + 10_000),
    ...(options.live === undefined ? {} : { live: options.live }),
    ...(options.pollMs === undefined ? {} : { pollMs: options.pollMs }),
  });
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}

describe('createExecutorSessionApiLog snapshot', () => {
  it('projects a stopped log into the v1 wire view: title, link, orders, fills, approvals', async () => {
    const view = await apiOf().snapshot(SESSION_ID);
    expect(view.executorSessionId).toBe(SESSION_ID);
    expect(view.status).toBe('stopped');
    expect(view.title).toBe('多市场组合');
    expect(view.asOfSeq).toBe(10);
    // v2 的 link 是一组打开的 agent，v1 wire 只画第一条。
    expect(view.link).toEqual({ status: 'linked', sessionId: 'ag_1' });
    // header 的账号目录就是 view 的执行器目录。
    expect(view.executors.map((entry) => entry.executorId)).toEqual(['paper:binance:usdm', 'live:longbridge:stock']);
    expect(view.orders).toEqual([{
      clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper',
      status: 'ack', qty: '0.05', price: '68420', venueOrderId: 'v-1',
      instrument: 'BTCUSDT', side: 'buy', orderType: 'limit',
    }]);
    expect(view.fills).toEqual([{
      fillId: 'f1', orderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp',
      mode: 'paper', qty: '0.02', price: '68400', fee: '0.1', source: 'session', seq: 8,
    }]);
    expect(view.approvals).toEqual([{
      actionId: 'a1', target: { kind: 'compose' }, remainingMs: 50_000,
      policy: 'human-approval', deadline: BASE + 60_000,
    }]);
    expect(view.portfolio.openOrders).toBe(1);
    expect(view.portfolio.pendingApprovals).toBe(1);
    expect(view.actions.map((entry) => entry.actionId)).toEqual(['act-order-perp']);
    // v2 没有 turn/clock 事件：turns 恒空，clock 是 idle 缺省。
    expect(view.turns).toEqual([]);
    expect(view.clock.status).toBe('idle');
  });

  it('maps activity with time from at and keeps secrets in args off the wire', async () => {
    const view = await apiOf().snapshot(SESSION_ID);
    expect(view.activity.map((entry) => [entry.seq, entry.time, entry.type])).toEqual([
      [1, BASE + 1_000, 'session/created'],
      [2, BASE + 2_000, 'session/started'],
      [3, BASE + 3_000, 'link/agent-opened'],
      [4, BASE + 4_000, 'title/title'],
      [5, BASE + 5_000, 'action/call'],
      [6, BASE + 6_000, 'order/intent'],
      [7, BASE + 7_000, 'order/ack'],
      [8, BASE + 8_000, 'fill/fill'],
      [9, BASE + 9_000, 'approval/request'],
      [10, BASE + 10_000, 'session/stopped'],
    ]);
    expect(view.activity.find((entry) => entry.type === 'action/call')?.data).toEqual({
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step', requestId: 'r1',
    });
    const wire = JSON.stringify(view);
    expect(wire).not.toContain('do-not-leak');
    expect(wire).not.toContain('apiSecret');
  });

  it('reports the activity window and honours a paging request', async () => {
    const api = apiOf();
    const tail = await api.snapshot(SESSION_ID);
    expect(tail.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 10, loadedEvents: 10 });

    const pinned = await api.snapshot(SESSION_ID, { beforeSeq: 8 });
    expect(pinned.activity.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pinned.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 10, loadedEvents: 7 });
  });

  it('reuses the replay while lastSeq is unchanged instead of re-reading the log', async () => {
    const reads = { count: 0 };
    const api = apiOf({ sessions: sourceOf(recordOf(LOG, reads)) });
    await api.snapshot(SESSION_ID);
    const second = await api.snapshot(SESSION_ID);
    expect(reads.count).toBe(1);
    expect(second.title).toBe('多市场组合');
  });
});

describe('createExecutorSessionApiLog history', () => {
  it('pages the v2 log with the shared selector and reports an empty chat baseline', async () => {
    const page = await apiOf().history(SESSION_ID, { beforeSeq: 8 });
    expect(page.activity.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // asOfSeq 是投影截点（throughSeq 的缺省是日志末条），不是这一页的末条 —— 与 v1 同口径。
    expect(page).toMatchObject({ firstSeq: 1, hasMore: false, totalEvents: 10, loadedEvents: 7, asOfSeq: 10 });
    // v2 没有 Turn/action 锚点：基线字段给全，但都是空的。
    expect(page.chatBaseline).toEqual({
      projectionAsOfSeq: 10, turns: [], openTurn: null, openActions: [], openOrders: [], activeApprovals: [],
    });
  });

  it('pins the page at throughSeq', async () => {
    const page = await apiOf().history(SESSION_ID, { beforeSeq: 10, throughSeq: 5 });
    expect(page.activity.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(page.asOfSeq).toBe(5);
  });
});

describe('createExecutorSessionApiLog streams', () => {
  it('opens eventStream with one full replace frame', async () => {
    const frames = await collect<ExecutorViewEvent>(apiOf().eventStream(SESSION_ID));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ seq: 10, type: 'view/replace' });
    const frame = frames[0];
    if (frame?.type === 'view/replace') {
      expect(frame.view.status).toBe('stopped');
      expect(frame.view.title).toBe('多市场组合');
      expect(frame.view.activity).toHaveLength(10);
      expect(frame.view.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 10, loadedEvents: 10 });
    }
  });

  it('pushes a fresh replace frame when the log grows, and stays quiet otherwise', async () => {
    const log: ExecutorEventLog[] = [ev(1, 'session/created', { by: 'human' }), ev(2, 'title/title', { title: '实时标题' })];
    const api = apiOf({ sessions: sourceOf(recordOf(log)), live: true, pollMs: 1 });
    const iterator = api.eventStream(SESSION_ID, 2)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toMatchObject({ seq: 2, type: 'view/replace' });

    // 日志没变时轮询不该发帧：等几个轮询周期后直接追加新事件。
    await new Promise((resolve) => setTimeout(resolve, 10));
    log.push(ev(3, 'title/title', { title: '又改标题' }));
    const frame = await iterator.next();
    expect(frame.value).toMatchObject({ seq: 3, type: 'view/replace' });
    if (frame.value?.type === 'view/replace') expect(frame.value.view.title).toBe('又改标题');
    await iterator.return?.();
  });

  it('opens the journal with the tail window and the empty baseline', async () => {
    const frames = await collect<ExecutorJournalFrame>(apiOf().journal(SESSION_ID));
    expect(frames).toHaveLength(1);
    const opened = frames[0];
    expect(opened).toMatchObject({ type: 'opened', cursor: 10, hasMore: false });
    if (opened?.type === 'opened') {
      expect(opened.entries.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(opened.projections.status).toBe('stopped');
      expect(opened.projections.title).toBe('多市场组合');
      expect(opened.chatBaseline).toEqual({
        projectionAsOfSeq: 10, turns: [], openTurn: null, openActions: [], openOrders: [], activeApprovals: [],
      });
    }
  });
});

describe('createExecutorSessionApiLog submit and errors', () => {
  it('delegates submit to the bridge without looking the session up', async () => {
    const bridge = bridgeOf([listing()]);
    const api = apiOf({ bridge });
    const call: ActionCall = {
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' }, args: {},
    };
    await expect(api.submit('unknown-session', call)).resolves.toEqual({ ok: true, actionId: 'a1', status: 'queued' });
    expect(bridge.submits).toEqual([call]);
  });

  it('throws typed errors and omits the collection surface', async () => {
    const api = apiOf();
    await expect(api.snapshot('missing')).rejects.toMatchObject({ code: 'not-found' });
    await expect(api.history('missing', { beforeSeq: 1 })).rejects.toMatchObject({ code: 'not-found' });
    await expect(api.eventStream(SESSION_ID, -1)[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: 'bad-from-seq' });
    await expect(api.journal(SESSION_ID, -1)[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: 'bad-from-seq' });
    // v2 source seam 只有 get：集合/生命周期入口不假装提供。
    expect(api.list).toBeUndefined();
    expect(api.create).toBeUndefined();
    expect(api.createBacktest).toBeUndefined();
    expect(api.stop).toBeUndefined();
    expect(api.link).toBeUndefined();
    expect(api.unlink).toBeUndefined();
    expect(api.reconcile).toBeUndefined();
  });
});
