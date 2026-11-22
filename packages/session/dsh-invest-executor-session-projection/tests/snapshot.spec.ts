import { expect, it } from 'vitest';
import * as projection from '../src/index.ts';
import { ProjectionError } from '../src/projection.ts';
import { projectExecutorSession } from '../src/snapshot.ts';
import { actionCall, clockStarted, clockTick, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;

const EVENTS = [
  actionCall(1, 'a', E1),
  ev(2, 'risk/assess', { actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 }),
  ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval: { outcome: 'rejected', decidedBy: 'u', decidedAt: 3, decisionSource: 'human', policy: 'human-approval', deadline: 1000 } }),
  ev(4, 'order/intent', { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 1, price: 100, status: 'unknown' }),
  ev(5, 'account/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 1000, cash: 1000, balances: {} }),
  clockStarted(6, 60_000),
  clockTick(7, 60_000, { cause: 'schedule', coalescedCount: 0, barCount: 1 }),
];

it('composes every section with the last seq', () => {
  const snapshot = projectExecutorSession(EVENTS);
  expect(snapshot.asOfSeq).toBe(7);
  expect(snapshot.inbox).toHaveLength(1);
  expect(snapshot.orders.c1?.status).toBe('unknown');
  expect(snapshot.approvals[0]?.outcome).toBe('rejected');
  expect(snapshot.accounts['paper:binance:usdm|a1|paper']?.equity).toBe(1000);
  expect(snapshot.portfolio.equity).toBe(1000);
});

it('keeps the clock in the snapshot without projecting bars', () => {
  const snapshot = projectExecutorSession(EVENTS);
  expect(snapshot.clock).toMatchObject({ status: 'running', nextAt: 120_000, lastTickAt: 60_000, lastCause: 'schedule', coalescedCount: 0, barCount: 1, asOfSeq: 7 });
  expect(snapshot.clock.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
  expect(snapshot).not.toHaveProperty('bars');
});

it('is deterministic and a prefix has that prefix last seq', () => {
  expect(projectExecutorSession([...EVENTS])).toEqual(projectExecutorSession(EVENTS));
  const prefix = projectExecutorSession(EVENTS.slice(0, 3));
  expect(prefix.asOfSeq).toBe(3);
  expect(prefix.inbox[0]).toMatchObject({ status: 'settled', result: 'rejected' });
  expect(prefix.orders).toEqual({});
  expect(prefix.clock).toMatchObject({ status: 'idle', asOfSeq: 0 });
  expect(projection.projectInbox(EVENTS).items).toEqual(projectExecutorSession(EVENTS).inbox);
});

it('rejects out-of-order or duplicate seq', () => {
  expect(() => projectExecutorSession([ev(2, 'title/title', {}), ev(1, 'title/title', {})])).toThrow(ProjectionError);
  expect(() => projectExecutorSession([ev(1, 'title/title', {}), ev(1, 'title/title', {})])).toThrow(ProjectionError);
});

it('returns an empty snapshot for an empty log', () => {
  expect(projectExecutorSession([])).toMatchObject({ asOfSeq: 0, orders: {}, fills: {}, positions: {}, accounts: {} });
  expect(projectExecutorSession([]).inbox).toEqual([]);
  expect(projectExecutorSession([]).clock).toMatchObject({ status: 'idle', nextAt: null, asOfSeq: 0 });
});

it('exports the package surface', () => {
  expect(projection.createProjectionRegistry).toBeTypeOf('function');
  expect(projection.projectInbox).toBeTypeOf('function');
  expect(projection.projectTrades).toBeTypeOf('function');
  expect(projection.projectAccounts).toBeTypeOf('function');
  expect(projection.projectApprovals).toBeTypeOf('function');
  expect(projection.projectReconcile).toBeTypeOf('function');
  expect(projection.projectClock).toBeTypeOf('function');
  expect(projection.clockProjection).toBeTypeOf('object');
});
