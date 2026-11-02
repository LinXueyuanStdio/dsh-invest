/**
 * 决策流的成交聚合:数量、均价、成交比例、手续费与决策盈亏。
 *
 * 这些断言钉的是**账本口径**,不是渲染:同一笔开仓在仓位未平时是浮动的,平掉之后
 * 变成已实现;部分成交必须给出真实比例。数字错了页面看起来一样,所以必须单独测。
 */
import { describe, expect, test } from 'vitest';
import { fillSummariesOf } from '../../src/client/trading-decisions.ts';

const intent = (clientOrderId: string, qty: number, side: 'buy' | 'sell' = 'buy', instrumentId = 'BTC/USDT'): Record<string, unknown> => ({
  type: 'intent',
  intent: { clientOrderId, qty, side, instrumentId, limitPrice: 100 },
});

const fill = (clientOrderId: string, qty: number, price: number, side: 'buy' | 'sell' = 'buy', feeNotional?: number): Record<string, unknown> => ({
  type: 'fill',
  fill: { clientOrderId, qty, price, side, instrumentId: 'BTC/USDT', notional: qty * price, ...(feeNotional === undefined ? {} : { feeNotional }) },
});

describe('fillSummariesOf', () => {
  test('aggregates partial fills and sums fees', () => {
    const summary = fillSummariesOf([
      intent('c1', 10),
      fill('c1', 4, 100, 'buy', 0.4),
      fill('c1', 6, 110, 'buy', 0.6),
    ]).get('c1')!;
    expect(summary.orderQty).toBe(10);
    expect(summary.filledQty).toBe(10);
    expect(summary.fillPct).toBe(100);
    expect(summary.count).toBe(2);
    expect(summary.avgPrice).toBe(106);
    expect(summary.fee).toBeCloseTo(1);
    expect(summary.role).toBe('open');
    expect(summary.pnlKind).toBe('unrealized');
  });

  test('keeps a partial fill partial and never rounds it up', () => {
    const summary = fillSummariesOf([intent('c1', 10), fill('c1', 4, 100)]).get('c1')!;
    expect(summary.fillPct).toBe(40);
    expect(summary.filledQty).toBe(4);
  });

  test('has no fee when every fill lacks feeNotional', () => {
    const summary = fillSummariesOf([intent('c1', 1), fill('c1', 1, 100)]).get('c1')!;
    expect(summary.fee).toBeUndefined();
  });

  test('attributes realized PnL back to the opening decision when a later fill closes it', () => {
    const summaries = fillSummariesOf([
      intent('open', 10, 'buy'),
      fill('open', 10, 100, 'buy'),
      intent('close', 5, 'sell'),
      fill('close', 5, 110, 'sell'),
    ], new Map([['BTC/USDT', 120]]));
    const open = summaries.get('open')!;
    const close = summaries.get('close')!;
    expect(close.role).toBe('close');
    expect(close.pnlKind).toBe('realized');
    expect(close.pnl).toBe(50);
    // 开仓帖:已实现 50 + 剩余 5 的浮动 (120-100)*5 = 100。
    expect(open.pnl).toBe(150);
    expect(open.pnlKind).toBe('mixed');
  });

  test('handles a short position and a long-open overshoot', () => {
    const short = fillSummariesOf([
      intent('short-open', 10, 'sell'),
      fill('short-open', 10, 100, 'sell'),
      intent('short-close', 5, 'buy'),
      fill('short-close', 5, 90, 'buy'),
    ], new Map([['BTC/USDT', 95]]));
    expect(short.get('short-close')!.pnl).toBe(50);
    // 剩余 5 空头:成本 100,标记 95 → 浮盈 25;加上已实现 50。
    expect(short.get('short-open')!.pnl).toBe(75);

    const flip = fillSummariesOf([
      intent('long', 10, 'buy'),
      fill('long', 10, 100, 'buy'),
      intent('flip', 15, 'sell'),
      fill('flip', 15, 110, 'sell'),
    ], new Map([['BTC/USDT', 100]]));
    const flipped = flip.get('flip')!;
    expect(flipped.role).toBe('mixed');
    // 平掉 10 多仓实现 100;剩下 5 空头在 100 买回 = 50;合计 150。
    expect(flipped.pnl).toBe(150);
  });

  test('creates a summary for an intent with no fill, with 0%', () => {
    const summary = fillSummariesOf([intent('c1', 10)]).get('c1')!;
    expect(summary).toMatchObject({ orderQty: 10, filledQty: 0, fillPct: 0, count: 0 });
    expect(summary.avgPrice).toBeUndefined();
    expect(summary.pnl).toBeUndefined();
    expect(summary.role).toBeUndefined();
  });

  test('a fill without an intent still yields a 100% summary', () => {
    const summary = fillSummariesOf([fill('orphan', 2, 100)]).get('orphan')!;
    expect(summary.orderQty).toBe(2);
    expect(summary.fillPct).toBe(100);
    expect(summary.role).toBe('open');
  });
});
