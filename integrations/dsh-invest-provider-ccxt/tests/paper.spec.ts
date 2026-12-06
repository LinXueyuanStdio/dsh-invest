/**
 * CCXT 模拟盘：spot 与永续两种账本、按交易所费率、湖符号编码。
 * @module tests/paper
 */

import { describe, expect, it } from 'vitest';
import type { ExecutorScope, OrderIntent, PaperBar, TradingAccount } from 'dsh-invest';
import { createCcxtPaperExecutor, DEFAULT_FEE_BPS, PAPER_FEE_BPS } from '../src/host/paper.ts';
import { ccxtManifests } from '../src/shared/manifest.ts';
import { SOURCES } from '../src/shared/descriptor.ts';

const T0 = 1_700_000_000_000;

function bar(price: number): PaperBar {
  return { at: T0, open: price, high: price, low: price, close: price };
}

function scope(prices: Readonly<Record<string, number>> = {}, seen?: { instrumentId?: string }) {
  const executorScope: ExecutorScope = {
    root: '/tmp/ccxt-paper',
    now: () => T0,
    egress: async () => { throw new Error('paper must not read egress'); },
    credentialStore: () => { throw new Error('paper must not read credentials'); },
    paper: {
      async instrument() { return undefined; },
      async bar(query) {
        if (seen !== undefined) seen.instrumentId = query.ticker;
        const price = prices[query.ticker];
        return price === undefined ? undefined : bar(price);
      },
      async funding() { return []; },
    },
  };
  return executorScope;
}

function account(balance = 100_000): TradingAccount {
  return { id: 'a1', label: 'ccxt paper', executorId: 'paper:ccxt.coinbase:spot', mode: 'paper', balance, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1 };
}

function intent(overrides: Partial<OrderIntent> = {}): OrderIntent {
  return {
    clientOrderId: 'c1', executorSessionId: 'es1', accountId: 'a1',
    instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 50_000,
    basis: 'sig', ...overrides,
  } as OrderIntent;
}

function spot(prices: Readonly<Record<string, number>> = {}, seen?: { instrumentId?: string }) {
  return createCcxtPaperExecutor({ scope: scope(prices, seen), id: 'paper:ccxt.coinbase:spot', venue: 'ccxt.coinbase', market: 'spot', now: () => T0 });
}

function perp(prices: Readonly<Record<string, number>> = {}) {
  return createCcxtPaperExecutor({ scope: scope(prices), id: 'paper:ccxt.hyperliquid:linear-pusdc', venue: 'ccxt.hyperliquid', market: 'linear-pusdc', now: () => T0 });
}

describe('CCXT paper 执行器', () => {
  it('spot：按交易所 taker 费率收双边手续费，湖符号是 encodeURIComponent', async () => {
    const seen: { instrumentId?: string } = {};
    const ex = spot({ 'BTC%2FUSDT': 50_000 }, seen);
    const fill = await ex.place(intent(), account());
    expect(seen.instrumentId).toBe('BTC%2FUSDT');
    // coinbase 60 bps：50_000 × 0.006 = 300。
    expect(fill.feeNotional).toBeCloseTo(300, 8);
    const snapshot = await ex.snapshotExecutorSession(account(), 'es1');
    expect(snapshot.cash).toBeCloseTo(100_000 - 50_000 - 300, 8);
    expect(snapshot.positions[0]).toMatchObject({ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 50_000 });
  });

  it('spot：卖出记已实现盈亏；不能做空', async () => {
    const ex = spot({ 'BTC%2FUSDT': 50_000 });
    await ex.place(intent(), account());
    const later = spot({ 'BTC%2FUSDT': 55_000 });
    later.restoreState('es1', ex.readState('es1'));
    const sell = await later.place(intent({ clientOrderId: 'c2', side: 'sell' }), account());
    expect(sell.feeNotional).toBeCloseTo(55_000 * 0.006, 8);
    const snapshot = await later.snapshotExecutorSession(account(), 'es1');
    expect(snapshot.realizedPnl).toBeCloseTo(5_000, 8);

    const short = spot({ 'BTC%2FUSDT': 50_000 });
    await expect(short.place(intent({ side: 'sell' }), account()))
      .rejects.toMatchObject({ message: 'insufficient-position' });
  });

  it('没有线上 bar 时：市价单按参考价，限价单拒绝（不拿委托价当成交价）', async () => {
    const ex = spot();
    const fill = await ex.place(intent(), account());
    expect(fill.price).toBe(50_000);
    await expect(ex.place(intent({ clientOrderId: 'l-no-bar', type: 'limit', limitPrice: 49_000 }), account()))
      .rejects.toMatchObject({ message: 'paper-price-unavailable' });
  });

  it('永续：保证金 + 手续费从钱包扣，权益含未实现盈亏', async () => {
    const ex = perp({ 'BTC%2FUSDC%3AUSDC': 100 });
    const fill = await ex.place(intent({ instrumentId: 'BTC/USDC:USDC', leverage: 10 }), account(10_000));
    // hyperliquid 4.5 bps：100 × 0.00045 = 0.045。
    expect(fill.feeNotional).toBeCloseTo(0.045, 10);
    const snapshot = await ex.snapshotExecutorSession(account(10_000), 'es1');
    expect(snapshot.cash).toBeCloseTo(10_000 - 0.045, 8);
    expect(snapshot.positions[0]).toMatchObject({ instrumentId: 'BTC/USDC:USDC', qty: 1, avgPrice: 100, leverage: 10 });
  });

  it('费率表有 curated 交易所，长尾用保守默认', () => {
    expect(PAPER_FEE_BPS['coinbase']).toBe(60);
    expect(PAPER_FEE_BPS['hyperliquid']).toBe(4.5);
    expect(DEFAULT_FEE_BPS).toBe(10);
  });

  it('curated manifest 在发现前就有 paper；发现后并入 live', () => {
    const coinbase = SOURCES.find((source) => source.id === 'ccxt.coinbase')!;
    const before = ccxtManifests([coinbase])[0]!;
    expect(before.facets.execution!.caps.modes).toEqual(['paper']);
    expect(before.facets.execution!.createIn!('paper', 'spot', scope()).id).toBe('paper:ccxt.coinbase:spot');

    const info = {
      id: 'coinbase', marketTypes: ['spot'], hasFetchOHLCV: true, timeframes: ['1m', '1d'],
      has: { createOrder: true, cancelOrder: true, fetchBalance: true, fetchPositions: true },
      sandbox: false, requiredCredentials: [],
    } as never;
    const after = ccxtManifests([coinbase], new Map([['coinbase', info]]))[0]!;
    expect(after.facets.execution!.caps.modes).toEqual(['paper', 'live']);
  });
});
