import { expect, it } from 'vitest';
import { projectTrades } from '../src/trades.ts';
import { ev } from './helpers/events.ts';

const ORDER = { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 1, price: 100 } as const;

function fill(seq: number, fillId: string, overrides: { mode?: 'paper' | 'live'; accountId?: string; qty?: number; side?: 'buy' | 'sell' } = {}) {
  return ev(seq, 'fill/fill', {
    fillId,
    clientOrderId: 'c1',
    executorId: 'paper:binance:usdm',
    accountId: overrides.accountId ?? 'a1',
    mode: overrides.mode ?? 'paper',
    instrument: 'BTCUSDT',
    side: overrides.side ?? 'buy',
    qty: overrides.qty ?? 0.4,
    price: 100,
    fee: 0.04,
    source: 'session',
  });
}

it('keeps unknown open until order/reconciled and dedupes fills', () => {
  const events = [
    ev(1, 'order/intent', { ...ORDER, status: 'unknown' }),
    ev(2, 'order/filled', ORDER),
    fill(3, 'f1'),
    fill(4, 'f1'),
  ];
  const state = projectTrades(events);
  expect(state.orders.c1).toMatchObject({ status: 'unknown', filledQty: 0 });
  expect(Object.keys(state.fills)).toEqual(['f1']);
  expect(state.positions['paper:binance:usdm|a1|paper|BTCUSDT']).toMatchObject({ qty: 0.4, avg: 100, source: 'fill' });

  const closed = projectTrades([...events, ev(5, 'order/reconciled', { clientOrderId: 'c1', diff: [{ field: 'qty', local: '0', external: '0.4' }], resolvedBy: 'agent' })]);
  expect(closed.orders.c1).toMatchObject({ status: 'reconciled', diff: [{ field: 'qty', local: '0', external: '0.4' }] });
});

it('keeps paper and live positions separate', () => {
  const state = projectTrades([fill(1, 'f1'), fill(2, 'f2', { mode: 'live', accountId: 'a2', qty: 0.2 })]);
  expect(Object.keys(state.positions).sort()).toEqual([
    'paper:binance:usdm|a1|paper|BTCUSDT',
    'paper:binance:usdm|a2|live|BTCUSDT',
  ]);
  expect(state.positions['paper:binance:usdm|a2|live|BTCUSDT']?.qty).toBe(0.2);
});

it('lets a position snapshot replace a fill-derived position, then accumulates later fills', () => {
  const state = projectTrades([
    fill(1, 'f1', { qty: 0.4 }),
    ev(2, 'position/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 2, avg: 110 }),
    fill(3, 'f2', { qty: 0.5 }),
  ]);
  expect(state.positions['paper:binance:usdm|a1|paper|BTCUSDT']).toMatchObject({ qty: 2.5, avg: 110, source: 'snapshot' });
});

it('derives fill instrument/side and advances filledQty from the order when the authoritative fill omits them', () => {
  const state = projectTrades([
    ev(1, 'action/call', {
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
      args: { clientOrderId: 'c1', instrument: 'BTCUSDT', side: 'buy', qty: 1, price: 100 },
    }),
    ev(2, 'order/submitted', { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'submitted', orderId: 'venue-1', qty: 1, price: 100 }),
    ev(3, 'fill/fill', { fillId: 'f1', orderId: 'venue-1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', qty: 1, price: 100, fee: 0.1, source: 'session' }),
  ]);
  expect(state.fills.f1).toMatchObject({ clientOrderId: 'c1', instrument: 'BTCUSDT', side: 'buy' });
  expect(state.orders.c1).toMatchObject({ filledQty: 1, instrument: 'BTCUSDT', side: 'buy' });
  expect(state.positions['paper:binance:usdm|a1|paper|BTCUSDT']).toMatchObject({ qty: 1, avg: 100 });
});

it('carries order type, side, reduceOnly, leverage, and partial fill quantity', () => {
  const state = projectTrades([
    ev(1, 'order/intent', {
      ...ORDER, status: 'intent', side: 'sell', orderType: 'limit', reduceOnly: true, leverage: 3, filledQty: 0,
    }),
    ev(2, 'order/partial', { ...ORDER, status: 'partial', side: 'sell', orderType: 'limit', reduceOnly: true, leverage: 3, filledQty: 0.4 }),
  ]);
  expect(state.orders.c1).toMatchObject({
    status: 'partial', side: 'sell', orderType: 'limit', reduceOnly: true, leverage: 3, filledQty: 0.4,
  });
});
