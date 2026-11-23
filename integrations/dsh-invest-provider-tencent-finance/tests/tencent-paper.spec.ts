/**
 * 腾讯 A 股 / ETF / 港股模拟盘：6 个执行器与 A 股规则。
 * @module tests/host/trading/tencent-paper
 */

import { describe, expect, it } from 'vitest';
import type { ExecutorScope, OrderIntent, PaperBar, TradingAccount } from 'dsh-invest';
import type { TencentPaperExecutor } from '../src/host/tencent-paper.ts';
import { tencentManifests } from '../src/shared/manifest.ts';

const T0 = 1_700_000_000_000;
const DAY = 86_400_000;

function bar(price: number): PaperBar {
  return { at: T0, open: price, high: price, low: price, close: price };
}

function scope(
  prices: Readonly<Record<string, number>> = {},
  instrument?: { stepSize?: number; minQty?: number; minNotional?: number; name?: string },
): ExecutorScope {
  return {
    root: '/tmp/tencent-paper',
    now: () => T0,
    egress: async () => { throw new Error('paper must not read egress'); },
    credentialStore: () => { throw new Error('paper must not read credentials'); },
    paper: {
      async instrument() { return instrument; },
      async bar(_venue, marketType, instrumentId) {
        const price = prices[`${marketType}:${instrumentId}`];
        return price === undefined ? undefined : bar(price);
      },
      async funding() { return []; },
    },
  };
}

function account(balance = 100_000): TradingAccount {
  return { id: 'a1', label: 'paper', executorId: 'paper:tencent:stock', mode: 'paper', balance, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1 };
}

function intent(overrides: Partial<OrderIntent> = {}): OrderIntent {
  return {
    clientOrderId: 'c1', executorSessionId: 'r1', accountId: 'a1',
    instrumentId: 'sh600519', side: 'buy', type: 'market', qty: 100, referencePrice: 10,
    basis: 'sig', ...overrides,
  } as OrderIntent;
}

/**
 * 从 manifest 投影出一个 paper 执行器。
 *
 * `ExecutionFacet.createIn` 的声明类型是基类 `TradingExecutor`（核心只认识那一面：
 * `place` 返回 `unknown`，快照/账本方法可选），而本包的切面永交给
 * `createTencentPaperExecutor` —— 所以这里收窄回它自己的类型，用例才能读
 * `feeNotional` / `realizedPnl` 与账本方法，而不必对每个返回值逐个断言形状。
 */
function paperOf(venue: string, market: string, scopeValue: ExecutorScope): TencentPaperExecutor {
  const manifest = tencentManifests().find((one) => one.id === venue);
  return manifest!.facets.execution!.createIn!('paper', market, scopeValue) as TencentPaperExecutor;
}

describe('Tencent paper 执行器', () => {
  it('6 个 manifest 投影出 7 个 paper 执行器', () => {
    const ids = tencentManifests().flatMap((manifest) =>
      (manifest.facets.execution?.caps.markets ?? []).map((market) => manifest.facets.execution!.createIn!('paper', market, scope()).id));
    expect(ids.sort()).toEqual([
      'paper:tencent.bj:stock', 'paper:tencent.hk:stock', 'paper:tencent.sh:stock',
      'paper:tencent.sz:stock', 'paper:tencent:etf', 'paper:tencent:stock',
      'paper:tencent:stock:1d',
    ]);
  });

  it('日线变体 paper:tencent:stock:1d 只读 1d 序列', async () => {
    const seen: { venue?: string; market?: string; tf?: string } = {};
    const base = scope({ 'stock:sh600519': 10 });
    const pinned = {
      ...base,
      paper: {
        ...base.paper!,
        async bar(venue: string, market: string, instrumentId: string, tf?: string) {
          seen.venue = venue; seen.market = market; seen.tf = tf;
          return base.paper!.bar(venue, market, instrumentId, tf);
        },
      },
    } as ExecutorScope;
    const ex = tencentManifests().find((m) => m.id === 'tencent-1d')!
      .facets.execution!.createIn!('paper', 'stock', pinned);
    expect(ex.id).toBe('paper:tencent:stock:1d');
    await ex.place(intent(), account());
    expect(seen).toEqual({ venue: 'tencent', market: 'stock', tf: '1d' });
  });

  it('A 股一手 100 股，佣金最低 5 元并含过户费', async () => {
    const ex = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }));
    const fill = await ex.place(intent(), account());
    // 1000 × 0.03% = 0.3 → 最低 5；过户费 1000 × 0.001% = 0.01。
    expect(fill.feeNotional).toBeCloseTo(5.01, 8);
    const snapshot = await ex.snapshotExecutorSession(account(), 'r1');
    expect(snapshot.cash).toBeCloseTo(100_000 - 1_000 - 5.01, 8);
    expect(snapshot.positions[0]).toMatchObject({ instrumentId: 'sh600519', qty: 100, avgPrice: 10 });
  });

  it('A 股 T+1：当天买入当天不能卖', async () => {
    const ex = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }));
    await ex.place(intent(), account());
    await expect(ex.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 100 }), account()))
      .rejects.toMatchObject({ message: 't1-not-sellable' });
  });

  it('按 stepSize 向下取整；不足一手时 order-too-small', async () => {
    const ex = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }));
    await expect(ex.place(intent({ qty: 50 }), account())).rejects.toMatchObject({ message: 'order-too-small' });

    const withStep = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }, { stepSize: 100, minQty: 100 }));
    const fill = await withStep.place(intent({ qty: 150 }), account());
    expect(fill.qty).toBe(100);
  });

  it('涨跌停按板块：创业板 20% 放行、25% 拒单', async () => {
    const ok = paperOf('tencent', 'stock', scope({ 'stock:sz300750': 12 }));
    await expect(ok.place(intent({ instrumentId: 'sz300750', referencePrice: 10 }), account())).resolves.toBeDefined();

    const bad = paperOf('tencent', 'stock', scope({ 'stock:sz300750': 12.5 }));
    await expect(bad.place(intent({ instrumentId: 'sz300750', referencePrice: 10 }), account()))
      .rejects.toMatchObject({ message: 'price-limit-exceeded' });
  });

  it('涨跌停按板块：北交所 30%、ST 5%', async () => {
    const bj = paperOf('tencent', 'stock', scope({ 'stock:bj430047': 13 }));
    await expect(bj.place(intent({ instrumentId: 'bj430047', referencePrice: 10 }), account())).resolves.toBeDefined();

    const st = paperOf('tencent', 'stock', scope({ 'stock:sh600001': 10.6 }, { name: 'ST某某' }));
    await expect(st.place(intent({ instrumentId: 'sh600001', referencePrice: 10 }), account()))
      .rejects.toMatchObject({ message: 'price-limit-exceeded' });
  });

  it('checkpoint 的 equity 用最新 mark，不是 avgPrice', async () => {
    const buy = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }));
    await buy.place(intent(), account());
    const later = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 11 }));
    later.restoreState('r1', buy.readState('r1'));
    await later.snapshotExecutorSession(account(), 'r1');
    const state = later.readState('r1') as { cash: number; equity: number };
    expect(state.equity).toBeCloseTo(state.cash + 100, 8);
  });

  it('卖出手续费含印花税；跨日后可卖', async () => {
    const ex = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 10 }));
    const buyScope = scope({ 'stock:sh600519': 10 });
    const buy = paperOf('tencent', 'stock', buyScope);
    await buy.place(intent(), account());
    // 用一个「第二天」的实例接管账本。
    const next = paperOf('tencent', 'stock', scope({ 'stock:sh600519': 11 }));
    next.restoreState('r1', { ...(buy.readState('r1') as object), openedAt: T0 - DAY });
    // restore 的 boughtDay 仍是当天；这里用第二天的时钟重建执行器。
    const atNextDay = { ...buyScope, now: () => T0 + DAY } as ExecutorScope;
    const sellEx = paperOf('tencent', 'stock', atNextDay);
    sellEx.restoreState('r1', buy.readState('r1'));
    const sell = await sellEx.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 100, referencePrice: 11 }), account());
    // 成交价来自湖（10），不是 intent 的参考价 11：1000 × 0.03% → 5；印花税 1.0；过户费 0.01。
    expect(sell.feeNotional).toBeCloseTo(5 + 1.0 + 0.01, 8);
    const snapshot = await sellEx.snapshotExecutorSession(account(), 'r1');
    expect(snapshot.realizedPnl).toBeCloseTo(0, 8);
    void ex; void next;
  });

  it('ETF 与 A 股共用股票行情，但有独立执行器', async () => {
    const ex = paperOf('tencent', 'etf', scope({ 'stock:sh510050': 3 }));
    const fill = await ex.place(intent({ instrumentId: 'sh510050', referencePrice: 3 }), account());
    // 立即成交返回 `OrderFill`（`fillId`），不是挂单 `RestingOrder`。
    expect(fill.fillId).toBeDefined();
    expect('id' in fill).toBe(false);
    expect(fill.price).toBe(3);
    expect(ex.id).toBe('paper:tencent:etf');
  });

  it('港股 T+0、双边印花税', async () => {
    const hk = scope();
    const ex = paperOf('tencent.hk', 'stock', hk);
    expect(ex.id).toBe('paper:tencent.hk:stock');
    await ex.place(intent({ instrumentId: 'hk00700', qty: 100, referencePrice: 300 }), account());
    const sell = await ex.place(intent({ clientOrderId: 'c2', side: 'sell', instrumentId: 'hk00700', qty: 100, referencePrice: 300 }), account());
    // 30000 × 0.03% = 9；印花税 30；过户费 0。
    expect(sell.feeNotional).toBeCloseTo(9 + 30, 8);
  });
});
