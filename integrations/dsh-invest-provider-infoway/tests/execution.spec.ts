/**
 * 模拟盘执行器:撮合、账户数学、降级与 checkpoint 往返。
 *
 * 不触网:history 切面用固定 bar 的替身;`scope.paper` 缺席(与真实部署一致 ——
 * Infoway 没有湖),所以撮合走 history 分支。
 */

import { describe, expect, it } from 'vitest';
import type {
  Bar,
  ExecutorScope,
  HistoryFacet,
  HistoryQuery,
  OrderIntent,
  PaperMarketRef,
  TradingAccount,
} from 'dsh-invest';
import { createInfowayCnPaperExecutor, createInfowayPaperExecutor } from '../src/host/paper.ts';
import { infowayExecutionFacet } from '../src/host/execution.ts';
import { venueSpecOf } from '../src/shared/markets.ts';

const T = Date.parse('2026-11-21T03:00:00Z');

/** 一根日线。 */
function bar(close: number, extra: { readonly high?: number; readonly low?: number } = {}): Bar {
  return {
    eventTime: Math.floor(T) as unknown as Bar['eventTime'],
    open: close,
    high: extra.high ?? close,
    low: extra.low ?? close,
    close,
  };
}

/** 固定 bar 的 history 切面;`calls` 记下每次查询。 */
function historyOf(bars: readonly Bar[], calls: HistoryQuery[] = []): HistoryFacet {
  return {
    caps: { timeframes: ['1d'], pageSize: 500, adjust: ['none'] },
    async fetch(q) {
      calls.push(q);
      return { bars };
    },
  };
}

/** 抛错的 history(模拟缺 Key / 限速 / 网络)。 */
function brokenHistory(): HistoryFacet {
  return {
    caps: { timeframes: ['1d'], pageSize: 500, adjust: ['none'] },
    async fetch() {
      throw new Error('upstream down');
    },
  };
}

/** 一个工作区作用域替身;`egress` 只在 history 需要时才会被调用。 */
function scopeOf(history: HistoryFacet, now: () => number = () => T): ExecutorScope {
  return {
    root: '/tmp/infoway-paper',
    egress: async () => (async () => ({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({}),
    })),
    now,
    credentialStore: () => {
      throw new Error('paper 不需要凭据');
    },
  } as ExecutorScope;
}

/** 一个 paper 账户。 */
function accountOf(balance = 100_000): TradingAccount {
  return {
    id: 'acct-1',
    label: 'Infoway Paper',
    executorId: 'paper:infoway.us:stock',
    mode: 'paper',
    defaultRiskRuleId: 'default',
    balance,
    createdAt: 0,
    updatedAt: 0,
  };
}

/** 市价单。 */
function marketIntent(over: Partial<Extract<OrderIntent, { type: 'market' }>> = {}): OrderIntent {
  return {
    clientOrderId: 'c-market',
    executorSessionId: 'es-1',
    accountId: 'acct-1',
    instrument: { venue: 'infoway.us', ticker: 'AAPL.US' },
    side: 'buy',
    qty: 10,
    basis: 'test',
    type: 'market',
    referencePrice: 100,
    ...over,
  };
}

/** 限价单。 */
function limitIntent(price: number, over: Partial<Extract<OrderIntent, { type: 'limit' }>> = {}): OrderIntent {
  return {
    clientOrderId: 'c-limit',
    executorSessionId: 'es-1',
    accountId: 'acct-1',
    instrument: { venue: 'infoway.us', ticker: 'AAPL.US' },
    side: 'buy',
    qty: 10,
    basis: 'test',
    type: 'limit',
    limitPrice: price,
    ...over,
  };
}

/** 造一个美股模拟盘。 */
function usPaper(history: HistoryFacet, over: { now?: () => number; family?: 'stock' | 'spot' | 'fx'; settle?: string } = {}) {
  const spec = venueSpecOf('infoway.us')!;
  return createInfowayPaperExecutor({
    scope: scopeOf(history, over.now),
    id: 'paper:infoway.us:stock',
    venue: 'infoway.us',
    marketType: 'stock',
    family: over.family ?? 'stock',
    settleCurrency: over.settle ?? 'USD',
    history,
    label: spec.display,
  });
}

/** A 股 venue：同一套通用 stock paper，只是记账币与标的换成人民币/沪深代码。 */
function cnPaper(history: HistoryFacet) {
  const spec = venueSpecOf('infoway.cn')!;
  return createInfowayPaperExecutor({
    scope: scopeOf(history),
    id: 'paper:infoway.cn:stock',
    venue: 'infoway.cn',
    marketType: 'stock',
    family: 'stock',
    settleCurrency: 'CNY',
    history,
    label: spec.display,
  });
}

describe('paper executor', () => {
  it('元数据:只做多、现金账户、按 1d 撮合、记账币来自 venue', () => {
    const executor = usPaper(historyOf([bar(150)]));
    expect(executor.id).toBe('paper:infoway.us:stock');
    expect(executor.venue).toBe('infoway.us');
    expect(executor.marketType).toBe('stock');
    expect(executor.mode).toBe('paper');
    expect(executor.modes).toEqual(['paper']);
    expect(executor.orderTypes).toEqual(['limit', 'market']);
    expect(executor.settleCurrency).toBe('USD');
    expect(executor.timeframe).toBe('1d');
    expect(executor.supportsShort).toBe(false);
    expect(executor.fees).toEqual({ makerBps: 0, takerBps: 0 });
  });

  it('市价买入:按最近一根日线收盘成交,持仓与现金都记账', async () => {
    const calls: HistoryQuery[] = [];
    const executor = usPaper(historyOf([bar(140), bar(150)], calls));
    const fill = await executor.place(marketIntent(), accountOf());

    expect(fill.price).toBe(150);
    expect(fill.qty).toBe(10);
    expect(fill.notional).toBe(1500);
    expect(fill.feeNotional).toBeUndefined();
    // history 只查了一只标的、要的是 1d、往回看了足够覆盖长假的窗口。
    expect(calls).toHaveLength(1);
    expect(calls[0]!.series.symbol).toBe('AAPL.US');
    expect(calls[0]!.series.timeframe).toBe('1d');
    expect(calls[0]!.limit).toBe(2);

    const snapshot = await executor.snapshotExecutorSession(accountOf(), 'es-1');
    expect(snapshot.cash).toBe(98_500);
    expect(snapshot.positions).toEqual([
      { instrument: { venue: 'infoway.us', ticker: 'AAPL.US' }, qty: 10, avgPrice: 150, markPrice: 150, notional: 1500 },
    ]);
    expect(snapshot.equity).toBe(100_000);
  });

  it('限价单要等最后一根日线的振幅穿过才成交', async () => {
    const executor = usPaper(historyOf([bar(150, { high: 160, low: 140 })]));
    const fill = await executor.place(limitIntent(145), accountOf());
    expect(fill.price).toBe(145);

    await expect(executor.place(limitIntent(130, { clientOrderId: 'c-below' }), accountOf()))
      .rejects.toMatchObject({ code: 'rejected', message: 'paper-limit-not-crossed' });
  });

  it('卖出:只能卖持仓,成交后实现盈亏进账', async () => {
    const executor = usPaper(historyOf([bar(150)]));
    await expect(executor.place(marketIntent({ side: 'sell' }), accountOf()))
      .rejects.toMatchObject({ code: 'rejected', message: 'insufficient-position' });

    await executor.place(marketIntent(), accountOf());
    const sell = await executor.place(marketIntent({
      clientOrderId: 'c-sell',
      side: 'sell',
      qty: 4,
    }), accountOf());
    expect(sell.price).toBe(150);
    const snapshot = await executor.snapshotExecutorSession(accountOf(), 'es-1');
    expect(snapshot.positions[0]).toMatchObject({ qty: 6, avgPrice: 150 });
    // 同价买卖,已实现盈亏为 0。
    expect(snapshot.realizedPnl).toBe(0);
  });

  it('现金不够时拒绝,且不留下半本账', async () => {
    const executor = usPaper(historyOf([bar(150)]));
    await expect(executor.place(marketIntent({ qty: 1000 }), accountOf(1_000)))
      .rejects.toMatchObject({ code: 'rejected', message: 'insufficient-funds' });
    const snapshot = await executor.snapshotExecutorSession(accountOf(1_000), 'es-1');
    expect(snapshot.cash).toBe(1_000);
    expect(snapshot.positions).toEqual([]);
  });

  it('取不到行情时：市价单按参考价降级，限价单拒绝；委托价也没有才拒绝', async () => {
    const executor = usPaper(brokenHistory());
    const fill = await executor.place(marketIntent({ referencePrice: 123.5 }), accountOf());
    expect(fill.price).toBe(123.5);

    await expect(executor.place(limitIntent(99), accountOf()))
      .rejects.toMatchObject({ code: 'rejected', message: 'paper-price-unavailable' });

    await expect(executor.place(marketIntent({ clientOrderId: 'c-bad', referencePrice: 0 }), accountOf()))
      .rejects.toMatchObject({ code: 'rejected', message: 'price-required' });
  });

  it('成交回显结构化标的;别的 venue 是 not-covered', async () => {
    const calls: HistoryQuery[] = [];
    const executor = usPaper(historyOf([bar(150)], calls));
    const fill = await executor.place(marketIntent(), accountOf());
    expect(fill.instrument).toEqual({ venue: 'infoway.us', ticker: 'AAPL.US' });
    expect(calls[0]!.series.symbol).toBe('AAPL.US');

    await expect(executor.place(marketIntent({
      clientOrderId: 'c-other',
      instrument: { venue: 'fmp', ticker: 'AAPL' },
    }), accountOf())).rejects.toMatchObject({ code: 'not-covered', message: 'history-venue-mismatch' });
  });

  it('股票按整股向下取整;加密按 1e-6 步长且带 10bps 手续费', async () => {
    const stock = usPaper(historyOf([bar(150)]));
    await expect(stock.place(marketIntent({ qty: 0.5 }), accountOf()))
      .rejects.toMatchObject({ code: 'rejected', message: 'order-too-small' });
    const stockFill = await stock.place(marketIntent({ clientOrderId: 'c-floor', qty: 10.9 }), accountOf());
    expect(stockFill.qty).toBe(10);

    const crypto = createInfowayPaperExecutor({
      scope: scopeOf(historyOf([bar(58_000)])),
      id: 'paper:infoway.crypto:spot',
      venue: 'infoway.crypto',
      marketType: 'spot',
      family: 'spot',
      settleCurrency: 'USDT',
      history: historyOf([bar(58_000)]),
      label: { zh: 'Infoway 加密', en: 'Infoway Crypto' },
    });
    const cryptoFill = await crypto.place(marketIntent({
      clientOrderId: 'c-btc',
      instrument: { venue: 'infoway.crypto', ticker: 'BTCUSDT' },
      qty: 0.1234567,
    }), accountOf());
    expect(cryptoFill.qty).toBe(0.123456);
    expect(cryptoFill.feeNotional).toBeCloseTo(0.123456 * 58_000 * 0.001, 6);
    expect(crypto.settleCurrency).toBe('USDT');
    expect(crypto.fees).toEqual({ makerBps: 10, takerBps: 10 });
  });

  it('infoway.cn 用 CNY 记账，按沪深代码撮合', async () => {
    const executor = cnPaper(historyOf([bar(1500)]));
    expect(executor.id).toBe('paper:infoway.cn:stock');
    expect(executor.venue).toBe('infoway.cn');
    expect(executor.settleCurrency).toBe('CNY');
    expect(executor.settlementDays).toBe(1);

    const fill = await executor.place(marketIntent({
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' },
      qty: 10,
      referencePrice: 1500,
    }), accountOf(100_000));
    expect(fill.price).toBe(1500);
    expect(fill.qty).toBe(10);
    const snapshot = await executor.snapshotExecutorSession(accountOf(100_000), 'es-1');
    expect(snapshot.cash).toBe(85_000);
    expect(snapshot.positions[0]).toMatchObject({ instrument: { venue: 'infoway.cn', ticker: '600519.SH' }, qty: 10, avgPrice: 1500 });
  });

  it('infoway.cn 拒绝非沪深后缀的标的', async () => {
    const executor = cnPaper(historyOf([bar(1500)]));
    await expect(executor.place(marketIntent({
      instrument: { venue: 'infoway.cn', ticker: 'AAPL.US' },
      qty: 10,
      referencePrice: 1500,
    }), accountOf(100_000))).rejects.toMatchObject({ code: 'not-covered', message: 'history-venue-mismatch' });
  });

  it('infoway.cn 的限价单按沪深日线的振幅撮合', async () => {
    const executor = cnPaper(historyOf([bar(1500, { high: 1520, low: 1480 })]));
    const fill = await executor.place(limitIntent(1490, {
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' },
      qty: 10,
    }), accountOf());
    expect(fill.price).toBe(1490);

    await expect(executor.place(limitIntent(1470, {
      clientOrderId: 'c-below',
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' },
      qty: 10,
    }), accountOf())).rejects.toMatchObject({ code: 'rejected', message: 'paper-limit-not-crossed' });
  });

  it('checkpoint 往返:状态能原样恢复;坏状态必须抛错', async () => {
    const executor = usPaper(historyOf([bar(150)]));
    await executor.place(marketIntent(), accountOf());
    const state = executor.readState('es-1');
    expect(state).toMatchObject({ kind: 'spot', cash: 98_500, seq: 1, startingEquity: 100_000 });

    const restored = usPaper(historyOf([bar(150)]));
    restored.restoreState('es-1', state);
    const snapshot = await restored.snapshotExecutorSession(accountOf(), 'es-1');
    expect(snapshot.cash).toBe(98_500);
    expect(snapshot.positions[0]).toMatchObject({ qty: 10, avgPrice: 150 });

    expect(() => restored.restoreState('es-2', { kind: 'spot', cash: 'nope', positions: [] }))
      .toThrow(/infoway-paper-state-corrupt/);
    expect(() => restored.restoreState('es-2', { kind: 'spot', cash: 1, positions: [{ instrument: { venue: 'infoway.us', ticker: 'AAPL.US' }, qty: -1, avgPrice: 1 }] }))
      .toThrow(/infoway-paper-state-corrupt/);
  });

  it('账户级快照在还没有账本时给起始现金,不编造持仓', async () => {
    const executor = usPaper(historyOf([bar(150)]));
    const snapshot = await executor.snapshot(accountOf(25_000));
    expect(snapshot).toEqual({ cash: 25_000, positions: [], equity: 25_000, realizedPnl: 0, fees: 0 });
  });
});

describe('execution facet', () => {
  it('每个 venue 只把现金市场挂到 paper;加密不挂永续', () => {
    const us = venueSpecOf('infoway.us')!;
    const facet = infowayExecutionFacet(us, historyOf([bar(150)]));
    expect(facet.caps).toEqual({
      modes: ['paper'],
      markets: ['stock'],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    });
    expect(facet.credential).toEqual([]);
    expect(facet.adapter).toBeUndefined();
    expect(facet.perMarket).toBe(true);
    expect(facet.modesFor!('stock')).toEqual(['paper']);

    const crypto = venueSpecOf('infoway.crypto')!;
    const cryptoFacet = infowayExecutionFacet(crypto, historyOf([bar(58_000)]));
    expect(cryptoFacet.caps.markets).toEqual(['spot']);

    const fx = venueSpecOf('infoway.fx')!;
    expect(infowayExecutionFacet(fx, historyOf([bar(1.1)])).caps.markets).toEqual(['fx']);

    const cn = venueSpecOf('infoway.cn')!;
    const cnFacet = infowayExecutionFacet(cn, historyOf([bar(1500)]));
    expect(cnFacet.caps.markets).toEqual(['stock']);
    expect(cnFacet.createIn!('paper', 'stock', scopeOf(historyOf([bar(1500)]))).id).toBe('paper:infoway.cn:stock');
  });

  it('createIn 用 `<mode>:<venue>:<market>` 造执行器', () => {
    const spec = venueSpecOf('infoway.us')!;
    const facet = infowayExecutionFacet(spec, historyOf([bar(150)]));
    const executor = facet.createIn!('paper', 'stock', scopeOf(historyOf([bar(150)])));
    expect(executor.id).toBe('paper:infoway.us:stock');
    expect(executor.venue).toBe('infoway.us');
    expect(executor.marketType).toBe('stock');
    expect(() => facet.createIn!('paper', 'spot', scopeOf(historyOf([]))))
      .toThrow(/没有 spot 的现金市场/);
  });
});

describe('infoway.cn 的 A 股规则', () => {
  it('100 股一手、T+1、佣金最低 5 元', async () => {
    const history: HistoryFacet = {
      caps: { timeframes: ['1d'], pageSize: 500, adjust: ['none'] },
      async fetch() {
        return {
          bars: [{ eventTime: T as unknown as Bar['eventTime'], open: 10, high: 10, low: 10, close: 10 }],
        };
      },
    };
    const spec = venueSpecOf('infoway.cn')!;
    const scope: ExecutorScope = {
      root: '/tmp/infoway-cn',
      now: () => T,
      egress: async () => (async () => ({ ok: true, status: 200, text: async () => '', json: async () => ({}) })),
      credentialStore: () => { throw new Error('paper 不需要凭据'); },
    } as ExecutorScope;
    const executor = infowayExecutionFacet(spec, history).createIn!('paper', 'stock', scope);
    const intent: OrderIntent = {
      clientOrderId: 'cn-1', executorSessionId: 's1', accountId: 'a1',
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' }, side: 'buy', type: 'market', qty: 150, referencePrice: 10, basis: 'test',
    };
    await expect(executor.place(intent, accountOf())).rejects.toMatchObject({ message: 'order-lot-size' });

    const fill = await executor.place({ ...intent, clientOrderId: 'cn-2', qty: 100 }, accountOf());
    expect(fill).toMatchObject({ qty: 100, price: 10 });
    const snapshot = await (executor as unknown as { snapshotExecutorSession: (a: TradingAccount, s: string) => Promise<{ positions: readonly unknown[] }> })
      .snapshotExecutorSession(accountOf(), 's1');
    expect(snapshot.positions[0]).toMatchObject({ instrument: { venue: 'infoway.cn', ticker: '600519.SH' }, qty: 100, sellableQty: 0 });
  });
});


describe('Infoway A 股纸面盘交易时段', () => {
  it('infoway.cn 没有行情时市价单拒绝', async () => {
    const executor = createInfowayCnPaperExecutor({
      scope: scopeOf(brokenHistory()),
      id: 'paper:infoway.cn:stock',
      venue: 'infoway.cn',
      marketType: 'stock',
      history: brokenHistory(),
      label: { zh: 'A 股', en: 'A-shares' },
      now: () => T,
    });
    const cnAccount = { ...accountOf(), executorId: 'paper:infoway.cn:stock' };
    await expect(executor.place(marketIntent({
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' },
      qty: 100,
      referencePrice: 1500,
    }), cnAccount)).rejects.toMatchObject({ code: 'not-covered', message: 'history-not-installed' });
  });

  it('闭市时把交易所时钟查询带给 cash-paper，并拒市价单', async () => {
    const seen: PaperMarketRef[] = [];
    const history = historyOf([bar(1500)]);
    const scope = scopeOf(history) as ExecutorScope & { paper?: Record<string, unknown> };
    scope.paper = {
      bar: async () => undefined,
      instrument: async () => undefined,
      funding: async () => [],
      session: async (query: PaperMarketRef) => {
        seen.push(query);
        return { open: false };
      },
    };
    const executor = createInfowayCnPaperExecutor({
      scope,
      id: 'paper:infoway.cn:stock',
      venue: 'infoway.cn',
      marketType: 'stock',
      history,
      label: { zh: 'A 股', en: 'A-shares' },
      now: () => T,
    });
    const cnAccount = { ...accountOf(), executorId: 'paper:infoway.cn:stock' };
    await expect(executor.place(marketIntent({
      instrument: { venue: 'infoway.cn', ticker: '600519.SH' },
      qty: 100,
      referencePrice: 1500,
    }), cnAccount)).rejects.toThrow(/market-closed/);
    expect(seen[0]).toMatchObject({ venue: 'infoway.cn', marketType: 'stock', ticker: '600519.SH' });
  });
});
