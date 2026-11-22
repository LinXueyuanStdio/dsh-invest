import { expect, it } from 'vitest';
import { createExecutorSessionApi } from '../src/api.ts';
import { toProjectedSession } from '../src/snapshot-map.ts';
import { ExecutorApiError, readList } from '../src/view.ts';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionRecord } from '../src/source.ts';
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts';

const PERP = 'paper:binance:usdm';

/** lastSeq 存在时 snapshot 才该缓存；用读取计数验证，不靠内部状态。 */
function countingRecord(log: readonly ExecutorEvent[]): { record: ExecutorSessionRecord; reads: () => number } {
  let reads = 0;
  return {
    record: {
      id: header.executorSessionId,
      header,
      lastSeq: () => log.at(-1)?.seq ?? 0,
      events(options) {
        reads += 1;
        const fromSeq = options?.fromSeq ?? 1;
        return (async function* replay() {
          for (const item of log) if (item.seq >= fromSeq) yield item;
        })();
      },
    },
    reads: () => reads,
  };
}


it('folds title/status from the log and returns a typed not-found', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'title/title', { text: '执行会话 · binance/perp · paper', source: 'auto' }),
      event(3, 'session/running', { status: 'running' }),
      event(4, 'session/stopped', { status: 'stopped' }),
      event(5, 'session/running', { status: 'running' }),
    ])),
    now: () => 1_000,
  });
  const view = await api.snapshot(header.executorSessionId);
  expect(view.title).toBe('执行会话 · binance/perp · paper');
  expect(view.status).toBe('stopped');
  expect(view.asOfSeq).toBe(5);
  expect(view.actions).toHaveLength(1);
  expect(view.clock).toEqual({
    status: 'idle', scheduleKind: null, nextAt: null,
    lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0,
  });

  await expect(api.snapshot('es_missing')).rejects.toMatchObject({ code: 'not-found' });
  await expect(api.snapshot('es_missing')).rejects.toBeInstanceOf(ExecutorApiError);
});

it('maps the real projection into wire-normalized records without inventing fields', () => {
  const events = [
    event(1, 'action/call', { actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' }, rationale: '手动补仓' }),
    event(2, 'account/snapshot', { executorId: PERP, accountId: 'a-perp', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 10842.2, cash: 1000, balances: { BTC: 0.1 } }),
    event(3, 'order/intent', { clientOrderId: 'c1', executorId: PERP, accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', side: 'buy', orderType: 'limit', qty: 0.05, price: 68420, status: 'intent' }),
    event(4, 'fill/fill', { fillId: 'f1', clientOrderId: 'c1', executorId: PERP, accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', side: 'buy', qty: 0.05, price: 68420, fee: 1.71, source: 'session' }),
    event(5, 'risk/assess', { actionId: 'act-1', verdict: 'ask', policy: 'human-approval', deadline: 600000 }),
    event(6, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
    event(7, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 1 }),
  ];
  const mapped = toProjectedSession(projectExecutorSession(events), header, {
    eventTimes: new Map(events.map((event) => [event.seq, event.time])),
  });
  expect(mapped.accounts).toEqual([
    { executorId: PERP, accountId: 'a-perp', mode: 'paper', equity: '10842.2', currency: 'USDT', unrealizedPnl: '', exposure: '' },
  ]);
  // 订单的 time 是它最后一次状态更新的时间（这笔单随后在 seq 4 被成交回报刷新）。
  expect(readList(mapped.orders)[0]).toMatchObject({
    clientOrderId: 'c1', qty: '0.05', price: '68420', time: 4,
    instrument: 'BTCUSDT', side: 'buy', filledQty: '0.05',
  });
  expect(readList(mapped.fills)[0]).toMatchObject({
    fillId: 'f1', orderId: 'c1', qty: '0.05', fee: '1.71', source: 'session', seq: 4, time: 4,
    instrument: 'BTCUSDT', side: 'buy',
  });
  expect(readList(mapped.approvals)[0]).toMatchObject({
    actionId: 'act-1', policy: 'human-approval', deadline: 600000,
    order: 'buy 0.05 BTCUSDT · limit 68420', reason: '手动补仓', notional: '',
    orderView: {
      clientOrderId: 'act-1', executorId: PERP, accountId: 'a-perp', mode: 'paper', status: 'intent',
      qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy', orderType: 'limit',
    },
  });
  expect(mapped.portfolio).toMatchObject({ currency: 'USDT', equity: '10842.2', unrealizedPnl: '', exposure: '' });
  expect(mapped.clock).toEqual({
    status: 'running', scheduleKind: 'every', nextAt: 120_000,
    lastTickAt: 60_000, lastCause: 'schedule', coalescedCount: 0, barCount: 1,
  });
  expect(mapped.clock).not.toHaveProperty('schedule');
});

it('maps a stopped clock without synthesizing the next occurrence', () => {
  const events = [
    event(1, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
    event(2, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'bar', coalescedCount: 1, barCount: 2 }),
    event(3, 'clock/stopped', { reason: 'session-stopped' }),
  ];
  const mapped = toProjectedSession(projectExecutorSession(events), header);
  expect(mapped.clock).toMatchObject({
    status: 'stopped', scheduleKind: 'every', lastTickAt: 60_000,
    lastCause: 'bar', coalescedCount: 1, barCount: 2,
  });
  expect(mapped.clock).not.toHaveProperty('nextAt');
});

it('does not invent an inbox row on submit', async () => {
  const bridge = bridgeOf([listing()]);
  const api = createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 });
  const before = await api.snapshot(header.executorSessionId);
  const result = await api.submit(header.executorSessionId, {
    actionId: 'act-9', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' },
    args: { symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
  });
  expect(result).toEqual({ ok: true, actionId: 'act-9', status: 'queued' });
  expect(bridge.submits).toHaveLength(1);
  expect((await api.snapshot(header.executorSessionId)).inbox).toHaveLength(before.inbox.length);
});

it('carries the intent instrument/side and the order event time into records', () => {
  const events = [
    event(1, 'action/call', {
      actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' },
      args: { clientOrderId: 'c1', instrument: 'BTCUSDT', side: 'sell', type: 'limit', qty: '0.05', price: '68420' },
    }),
    event(2, 'order/intent', {
      clientOrderId: 'c1', executorId: PERP, accountId: 'a-perp', mode: 'paper',
      qty: 0.05, price: 68420, status: 'intent',
    }),
  ];
  const mapped = toProjectedSession(projectExecutorSession(events), header, {
    eventTimes: new Map(events.map((entry) => [entry.seq, entry.time])),
  });
  expect(readList(mapped.orders)[0]).toMatchObject({
    clientOrderId: 'c1', instrument: 'BTCUSDT', side: 'sell', time: 2,
  });
});

it('reads the log once while lastSeq is unchanged and hands out detached views', async () => {
  const log = [
    event(1, 'session/created', { status: 'created' }),
    event(2, 'title/title', { text: '第一次标题', source: 'auto' }),
    event(3, 'session/running', { status: 'running' }),
  ];
  const counted = countingRecord(log);
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(counted.record), now: () => 1_000 });

  const first = await api.snapshot(header.executorSessionId);
  expect(counted.reads()).toBe(1);
  const second = await api.snapshot(header.executorSessionId);
  expect(counted.reads()).toBe(1);
  expect(second).toEqual(first);
  expect(second).not.toBe(first);

  // 缓存命中返回的是副本：调用方改它不能改到下一次的结果。
  (second as unknown as { title: string }).title = '调用方改过的标题';
  expect((await api.snapshot(header.executorSessionId)).title).toBe('第一次标题');
  expect(counted.reads()).toBe(1);
});

it('refolds after lastSeq advances and reports the new content', async () => {
  const log = [
    event(1, 'session/created', { status: 'created' }),
    event(2, 'title/title', { text: '旧标题', source: 'auto' }),
  ];
  const counted = countingRecord(log);
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(counted.record), now: () => 1_000 });
  expect((await api.snapshot(header.executorSessionId)).title).toBe('旧标题');
  expect(counted.reads()).toBe(1);

  log.push(event(3, 'title/title', { text: '新标题', source: 'auto' }));
  log.push(event(4, 'session/running', { status: 'running' }));
  const view = await api.snapshot(header.executorSessionId);
  expect(counted.reads()).toBe(2);
  expect(view.title).toBe('新标题');
  expect(view.status).toBe('running');
  expect(view.asOfSeq).toBe(4);

  await api.snapshot(header.executorSessionId);
  expect(counted.reads()).toBe(2);
});

it('keeps rebuilding without caching when the source has no lastSeq', async () => {
  const base = recordOf([
    event(1, 'session/created', { status: 'created' }),
    event(2, 'title/title', { text: '无缓存标题', source: 'auto' }),
  ]);
  let reads = 0;
  const record: ExecutorSessionRecord = {
    id: base.id,
    header: base.header,
    events(options) {
      reads += 1;
      return base.events(options);
    },
  };
  expect(record.lastSeq).toBeUndefined();
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record), now: () => 1_000 });

  expect((await api.snapshot(header.executorSessionId)).title).toBe('无缓存标题');
  expect((await api.snapshot(header.executorSessionId)).title).toBe('无缓存标题');
  expect(reads).toBe(2);
});

it('rebuilds the cached view when the action catalog changes without new events', async () => {
  const log = [event(1, 'session/created', { status: 'created' })];
  const counted = countingRecord(log);
  const actions = [listing()];
  const api = createExecutorSessionApi({ bridge: bridgeOf(actions), sessions: sourceWith(counted.record), now: () => 1_000 });
  expect((await api.snapshot(header.executorSessionId)).actions).toHaveLength(1);
  expect(counted.reads()).toBe(1);

  actions.push(listing({ actionId: 'act-2' }));
  expect((await api.snapshot(header.executorSessionId)).actions).toHaveLength(2);
  // action 目录变了但日志没变：可以复用 events，但 view 必须重建。
  expect(counted.reads()).toBe(1);
});
