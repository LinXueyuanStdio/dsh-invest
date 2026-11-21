import { expect, test } from 'vitest';
import {
  assertEventSequence,
  assertExecutorEventData,
  parseExecutorEvent,
  parseExecutorSessionHeader,
} from '../src/index.ts';

const header = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1762596180000,
  origin: 'human',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: { executors: [{
    executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper',
    accountId: 'a1', venue: 'binance', accountRef: 'vault:binance-paper-01',
  }] },
  risk: { mode: 'human-approval', limits: {} },
};

const rawEvents = [
  { seq: 1, time: 1, type: 'session/created', data: {} },
  { seq: 2, time: 2, type: 'clock/started', data: {
    schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000,
  } },
  { seq: 3, time: 3, type: 'clock/tick', data: {
    at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0,
  } },
  { seq: 4, time: 4, type: 'link/agent', data: { sessionId: 'agent-1', linkId: 'l1' } },
  { seq: 5, time: 5, type: 'action/call', data: {
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, args: {},
  } },
  { seq: 6, time: 6, type: 'order/ack', data: {
    executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', clientOrderId: 'c1', status: 'ack',
  } },
  { seq: 7, time: 7, type: 'fill/fill', data: {
    fillId: 'f1', orderId: 'o1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper',
    qty: 1, price: 2, fee: 0, source: 'session',
  } },
  { seq: 8, time: 8, type: 'clock/coalesced', data: {
    at: 120_000, scheduledAt: 120_000, cause: 'schedule', pendingCount: 1,
  } },
  { seq: 9, time: 9, type: 'clock/stopped', data: { reason: 'session-stopped' } },
  { seq: 10, time: 10, type: 'title/title', data: { text: '执行会话 · binance/perp · paper', source: 'auto' } },
];

test('parses a header and a small log through the public entry', () => {
  expect(parseExecutorSessionHeader(header).clock.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
  const events = rawEvents.map(parseExecutorEvent);
  expect(() => assertEventSequence(events)).not.toThrow();
  for (const event of events) assertExecutorEventData(event);
});

test('rejects a log with a gap and a log with an unknown first-class type', () => {
  expect(() => assertEventSequence([
    parseExecutorEvent({ seq: 1, time: 1, type: 'session/created', data: {} }),
    parseExecutorEvent({ seq: 3, time: 3, type: 'clock/tick', data: {
      at: 1, scheduledAt: 1, cause: 'schedule', coalescedCount: 0, barCount: 0,
    } }),
  ])).toThrow('sequence');
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'checkpoint/saved', data: {} })).toThrow(
    'unknown-event',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'clock/heartbeat', data: {} })).toThrow(
    'unknown-event',
  );
});

test('routes clock events to their own payload guard instead of letting them pass', () => {
  const badTick = parseExecutorEvent({ seq: 1, time: 1, type: 'clock/tick', data: {
    at: 1, scheduledAt: 1, cause: 'heartbeat', coalescedCount: 0, barCount: 0,
  } });
  expect(() => assertExecutorEventData(badTick)).toThrow('clock');
  const stopped = parseExecutorEvent({ seq: 2, time: 2, type: 'clock/stopped', data: {} });
  expect(() => assertExecutorEventData(stopped)).toThrow('clock');
});
