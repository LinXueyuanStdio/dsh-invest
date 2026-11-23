/**
 * 深交所 ETF 模拟盘：只吃日线，但按境内 ETF 的规则记账。
 * @module tests/host/trading/szse-paper
 */

import { describe, expect, it } from 'vitest';
import type { ExecutorScope, OrderIntent, PaperBar, TradingAccount } from 'dsh-invest';
import type { SzsePaperExecutor } from '../src/host/szse-paper.ts';
import { szseManifests } from '../src/shared/manifest.ts';

const T0 = 1_700_000_000_000;

function bar(price: number): PaperBar {
  return { at: T0, open: price, high: price, low: price, close: price };
}

function scope(prices: Readonly<Record<string, number>> = {}): ExecutorScope {
  return {
    root: '/tmp/szse-paper',
    now: () => T0,
    egress: async () => { throw new Error('paper must not read egress'); },
    credentialStore: () => { throw new Error('paper must not read credentials'); },
    paper: {
      async instrument() { return { stepSize: 100, minQty: 100 }; },
      async bar(_venue, _marketType, instrumentId) {
        const price = prices[instrumentId];
        return price === undefined ? undefined : bar(price);
      },
      async funding() { return []; },
    },
  };
}

function account(balance = 100_000): TradingAccount {
  return { id: 'a1', label: 'etf paper', executorId: 'paper:szse:etf', mode: 'paper', balance, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1 };
}

function intent(overrides: Partial<OrderIntent> = {}): OrderIntent {
  return {
    clientOrderId: 'c1',
    executorSessionId: 'es1',
    accountId: 'a1',
    instrumentId: '159915',
    side: 'buy',
    type: 'market',
    qty: 100,
    referencePrice: 10,
    basis: 'sig',
    ...overrides,
  } as OrderIntent;
}

/**
 * 从 manifest 投影出 ETF paper 执行器。
 *
 * `ExecutionFacet.createIn` 声明的是基类 `TradingExecutor`（`place` 返回 `unknown`，
 * 快照/账本方法可选）；本包的切面永交给 `createSzsePaperExecutor`，所以收窄回它自己
 * 的类型，用例才能读 `feeNotional` 与账本方法而不必逐个断言返回形状。
 */
function executorOf(scopeValue: ExecutorScope): SzsePaperExecutor {
  const manifest = szseManifests()[0]!;
  return manifest.facets.execution!.createIn!('paper', 'etf', scopeValue) as SzsePaperExecutor;
}

function paperOf(prices: Readonly<Record<string, number>> = {}) {
  return executorOf(scope(prices));
}

describe('SZSE ETF paper 执行器', () => {
  it('manifest 投影出 paper:szse:etf，并声明日线湖', () => {
    const manifest = szseManifests()[0]!;
    expect(manifest.facets.execution!.caps.markets).toEqual(['etf']);
    expect(manifest.facets.lake!.caps.markets).toEqual(['etf']);
    expect(paperOf().id).toBe('paper:szse:etf');
  });

  it('买入 100 份：佣金最低 5 元，ETF 免印花税/过户费', async () => {
    const ex = paperOf({ '159915': 10 });
    const fill = await ex.place(intent(), account());
    expect(fill.feeNotional).toBeCloseTo(5, 8);
    const snapshot = await ex.snapshotExecutorSession(account(), 'es1');
    expect(snapshot.cash).toBeCloseTo(100_000 - 1_000 - 5, 8);
  });

  it('T+1：当天买入当天不能卖', async () => {
    const ex = paperOf({ '159915': 10 });
    await ex.place(intent(), account());
    await expect(ex.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 100 }), account()))
      .rejects.toMatchObject({ message: 't1-not-sellable' });
  });

  it('按 stepSize 取整；10% 涨跌停', async () => {
    const ex = paperOf({ '159915': 10 });
    const fill = await ex.place(intent({ qty: 150 }), account());
    expect(fill.qty).toBe(100);

    const bad = paperOf({ '159915': 11.5 });
    await expect(bad.place(intent(), account())).rejects.toMatchObject({ message: 'price-limit-exceeded' });
  });

  it('卖出无印花税，checkpoint equity 用最新 mark', async () => {
    const buy = paperOf({ '159915': 10 });
    await buy.place(intent(), account());
    // 跨日卖出：用第二天的时钟重建执行器。
    const day2 = { ...scope({ '159915': 11 }), now: () => T0 + 86_400_000 } as ExecutorScope;
    const sellEx = executorOf(day2);
    sellEx.restoreState('es1', buy.readState('es1'));
    const sell = await sellEx.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 100 }), account());
    expect(sell.feeNotional).toBeCloseTo(5, 8);
    await sellEx.snapshotExecutorSession(account(), 'es1');
    const state = sellEx.readState('es1') as { cash: number; equity: number };
    expect(state.equity).toBeCloseTo(state.cash, 8);
    expect(state.cash).toBeGreaterThan(100_000);
  });
});
