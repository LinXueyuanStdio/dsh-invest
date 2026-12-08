import { describe, expect, it } from 'vitest';
import type { ExecutorSessionView, ExecutorViewEvent } from 'dsh-invest-executor-api';
import {
  createAccountStreamSource,
  createAccountStreamTicker,
  isAccountStreamKind,
} from '../../../src/host/trading/executor-account-stream.ts';

const INSTRUMENT = { venue: 'tencent', market: 'stock', ticker: '600022' } as const;

function viewOf(overrides: Partial<Record<keyof ExecutorSessionView, unknown>> = {}): ExecutorSessionView {
  return {
    executorSessionId: 'es_1',
    asOfSeq: 1,
    status: 'running',
    accounts: [{ accountId: 'a1', executorId: 'paper:tencent:stock', label: 'tencent/stock', mode: 'paper', venue: 'tencent', equity: '100000', currency: 'CNY', cash: '100000' }],
    positions: [],
    orders: [],
    fills: [],
    ...overrides,
  } as unknown as ExecutorSessionView;
}

function order(clientOrderId: string, time: number, status: string, qty = '100'): Record<string, unknown> {
  return { clientOrderId, executorId: 'paper:tencent:stock', accountId: 'a1', mode: 'paper', status, qty, price: '12', instrument: INSTRUMENT, side: 'buy', time };
}

function position(ticker: string, qty: string, mark: string): Record<string, unknown> {
  return { executorId: 'paper:tencent:stock', accountId: 'a1', instrument: { ...INSTRUMENT, ticker }, mode: 'paper', qty, avg: '12', mark, notional: '1200' };
}

function fill(fillId: string, time: number): Record<string, unknown> {
  return { fillId, orderId: 'c1', executorId: 'paper:tencent:stock', accountId: 'a1', mode: 'paper', qty: '100', price: '12', fee: '5', instrument: INSTRUMENT, side: 'buy', source: 'session', time };
}

describe('账户通道的帧语义', () => {
  it('首帧给最近订单，之后只推变化的那一张', () => {
    const pushed: unknown[] = [];
    const ticker = createAccountStreamTicker('orders', (payload) => { pushed.push(payload); });
    ticker.prime(viewOf({ orders: [order('c1', 1, 'ack'), order('c2', 2, 'ack')] }));
    expect(pushed).toHaveLength(2);
    expect((pushed[0] as { clientOrderId: string }).clientOrderId).toBe('c2');

    ticker.update(viewOf({ asOfSeq: 2, orders: [order('c1', 1, 'ack'), order('c2', 2, 'filled')] }));
    expect(pushed).toHaveLength(3);
    expect(pushed[2]).toMatchObject({ clientOrderId: 'c2', status: 'filled' });
  });

  it('持仓只在数量/标记价变化时推', () => {
    const pushed: unknown[] = [];
    const ticker = createAccountStreamTicker('positions', (payload) => { pushed.push(payload); });
    ticker.prime(viewOf({ positions: [position('600022', '100', '12.1')] }));
    expect(pushed).toHaveLength(1);
    ticker.update(viewOf({ asOfSeq: 2, positions: [position('600022', '100', '12.1')] }));
    expect(pushed).toHaveLength(1);
    ticker.update(viewOf({ asOfSeq: 3, positions: [position('600022', '100', '12.3')] }));
    expect(pushed).toHaveLength(2);
    expect(pushed[1]).toMatchObject({ instrument: { ticker: '600022' }, mark: '12.3' });
  });

  it('余额整组比较，成交只推新增', () => {
    const balance: unknown[] = [];
    const balances = createAccountStreamTicker('balance', (payload) => { balance.push(payload); });
    balances.prime(viewOf());
    expect(balance).toHaveLength(1);
    balances.update(viewOf({ asOfSeq: 2 }));
    expect(balance).toHaveLength(1);
    balances.update(viewOf({ asOfSeq: 3, accounts: [{ ...(viewOf().accounts[0] as object), cash: '99000' }] }));
    expect(balance).toHaveLength(2);

    const trades: unknown[] = [];
    const fills = createAccountStreamTicker('myTrades', (payload) => { trades.push(payload); });
    fills.prime(viewOf({ fills: [fill('f1', 1)] }));
    expect(trades).toHaveLength(1);
    fills.update(viewOf({ asOfSeq: 4, fills: [fill('f1', 1), fill('f2', 2)] }));
    expect(trades).toHaveLength(2);
    expect(trades[1]).toMatchObject({ fillId: 'f2' });
  });

  it('按 accountId 过滤，且只认四个账户通道', () => {
    const pushed: unknown[] = [];
    const ticker = createAccountStreamTicker('orders', (payload) => { pushed.push(payload); }, 'a2');
    ticker.prime(viewOf({ orders: [order('c1', 1, 'ack')] }));
    expect(pushed).toHaveLength(0);
    expect(isAccountStreamKind('orders')).toBe(true);
    expect(isAccountStreamKind('bars')).toBe(false);
  });
});

describe('视图流 → 账户帧', () => {
  it('replace 给首帧，patch 只推变化', async () => {
    const pushed: unknown[] = [];
    const filled = viewOf({ asOfSeq: 2, orders: [order('c1', 1, 'filled')] });
    async function* frames(): AsyncIterable<ExecutorViewEvent> {
      yield { seq: 1, type: 'view/replace', view: viewOf({ orders: [order('c1', 1, 'ack')] }) };
      yield { seq: 2, type: 'view/patch', patch: { asOfSeq: 2, orders: filled.orders } };
    }
    const source = createAccountStreamSource({ kind: 'orders', open: () => frames() });
    const stop = source.start((payload) => { pushed.push(payload); }, new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 10));
    stop();
    expect(pushed).toHaveLength(2);
    expect(pushed[1]).toMatchObject({ clientOrderId: 'c1', status: 'filled' });
  });
});
