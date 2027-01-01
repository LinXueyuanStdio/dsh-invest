import { describe, expect, it, vi } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { createMuxBroker } from '../../../src/host/mux/broker.ts';
import type { MuxHandle, MuxOpener } from '../../../src/host/mux/server.ts';
import { registerQuoteActions, type QuoteActionDeps } from '../../../src/host/quotes/actions.ts';
import { createQuoteService, type QuoteService } from '../../../src/host/quotes/service.ts';
import { createTickerAggregator } from '../../../src/host/quotes/ticker-aggregator.ts';
import type { InvestHub } from '../../../src/host/invest/hub/index.ts';
import { instrumentRefKey } from '../../../src/shared/invest/identity.ts';
import type { WatchlistQuote } from '../../../src/shared/watchlist.ts';

const stock = { venue: 'tencent', market: 'stock', ticker: '600519' };
const symbol = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' };
const context = { cwd: '/tmp/w', sessionId: 'session' };

function quoteOf(target: typeof symbol, overrides: Partial<WatchlistQuote> = {}): WatchlistQuote {
  return {
    key: instrumentRefKey(target), ...target, price: 10, prevClose: 9, pct: 11.11, chg: 1,
    providerId: target.venue, asOf: 1_000, fetchedAt: 2_000, stale: false, ...overrides,
  };
}

function setup(deps: QuoteActionDeps = {}, readRows: QuoteService['readRows'] = async () => ({ ok: true, quotes: [] })) {
  const registry = createActionRegistry();
  const dispose = registerQuoteActions(registry, { readRows }, { workspaceOf: async () => '/ws', ...deps });
  const broker = createBroker({ hostActions: registry, clientActions: () => [] });
  const dispatch = (kind: string, args: unknown, signal?: AbortSignal) =>
    broker.dispatch(`data.read_${kind}`, args, { ...context, signal });
  return { broker, dispose, dispatch };
}

describe('data.read_quotes', () => {
  it('在后台注册四个动作，卸载后清理注册表', () => {
    const { broker, dispose } = setup();
    expect(broker.manifest().actions.map((action) => action.name)).toEqual([
      'data.read_quotes', 'data.read_bars', 'data.read_trades', 'data.read_orderbook',
    ]);
    dispose();
    expect(broker.manifest().actions).toEqual([]);
  });

  it('按完整身份去重和重排，原样传递 ticker 和工作区，分别标明缺少的字段和标的', async () => {
    const other = { ...symbol, market: 'spot' };
    const readRows = vi.fn<QuoteService['readRows']>(async () => ({
      ok: true, quotes: [
        quoteOf(stock, { price: 1500, spark: [1, 2], cells: { 'demo:pe': 0, hidden: 1 } }),
        quoteOf(symbol, { funding: 0, stale: true }),
      ],
    }));
    const { dispatch } = setup({}, readRows);
    const fields = ['funding', 'demo:pe'];
    const result = await dispatch('quotes', { symbols: [symbol, stock, symbol, other], fields });
    expect(readRows).toHaveBeenCalledWith([symbol, stock, other], { workspace: '/ws', fields, signal: expect.any(AbortSignal) });
    expect(result).toMatchObject({ ok: true, result: {
      quotes: [
        { symbol, funding: 0, stale: true, missingFields: [{ field: 'demo:pe', reason: expect.any(String) }] },
        { symbol: stock, price: 1500, cells: { 'demo:pe': 0 }, missingFields: [{
          field: 'funding', reason: expect.any(String),
          next: { name: 'data.view_symbol', args: { symbol: stock, sections: ['funding'] } },
        }] },
      ],
      missing: [{ symbol: other, reason: expect.any(String) }],
    } });
    expect(JSON.stringify(result)).not.toMatch(/spark|hidden|fieldAsOf/);
  });

  it('经真实服务读取 ticker 信封，传递工作区，缺少前收时不返回虚假的涨跌', async () => {
    const subscribe = vi.fn<InvestHub['subscribe']>(async (_venue, _request, sink) => {
      sink.push({ payload: { last: 10, timestamp: 7 } });
      return { key: 'ticker', stop: vi.fn() };
    });
    const service = createQuoteService({
      facetOf: () => undefined,
      portFor: async () => { throw new Error('无批量源'); },
      aggregator: createTickerAggregator({ hub: { subscribe } }),
    });
    const { dispatch } = setup({}, service.readRows);
    const result = await dispatch('quotes', { symbols: [symbol], fields: ['price'] });
    expect(subscribe.mock.calls[0]?.[1]).toMatchObject({ workspace: '/ws', series: { symbol: symbol.ticker } });
    expect(result).toMatchObject({ ok: true, result: { quotes: [{
      symbol, price: 10, missingFields: [{ field: 'prev-close' }, { field: 'pct' }, { field: 'chg' }],
    }] } });
    expect(result).not.toHaveProperty('result.quotes.0.pct');
    expect(result).not.toHaveProperty('result.quotes.0.prevClose');
  });

  it('上游失败可重试，原文不进入模型', async () => {
    const { dispatch } = setup({}, async () => ({ ok: false, code: 'quote-failed', message: 'token=secret' }));
    const result = await dispatch('quotes', { symbols: [stock] });
    expect(result).toMatchObject({ ok: false, code: 'data-unavailable', retryable: true });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('多源同时限流时保留最长的退避时间，不暴露上游异常原文', async () => {
    const service = createQuoteService({
      facetOf: venue => ({
        caps: {},
        quote: async () => {
          throw Object.assign(new Error('token=secret'), {
            code: 'rate-limited', retryAfterMs: venue === stock.venue ? 1000 : 3000,
          });
        },
      }),
      portFor: async () => ({ fetchJson: vi.fn() }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
    });
    const { dispatch } = setup({}, service.readRows);
    const result = await dispatch('quotes', { symbols: [stock, symbol] });
    expect(result).toMatchObject({
      ok: false, code: 'data-unavailable', retryable: true,
      message: expect.stringContaining('rate-limited，retryAfterMs=3000'),
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('等待 ticker 时取消会停止订阅，不再取兜底 K 线', async () => {
    const controller = new AbortController();
    const stop = vi.fn();
    const bars = vi.fn();
    const service = createQuoteService({
      facetOf: () => undefined,
      portFor: async () => { throw new Error('无批量源'); },
      aggregator: createTickerAggregator({
        hub: { subscribe: async () => {
          controller.abort();
          return { key: 'ticker', stop };
        } },
        bars,
      }),
    });
    const { dispatch } = setup({}, service.readRows);
    expect(await dispatch('quotes', { symbols: [symbol] }, controller.signal)).toMatchObject({ code: 'superseded' });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(bars).not.toHaveBeenCalled();
  });

  it.each([
    { symbols: [] }, { symbols: [{ venue: 'tencent', ticker: 'x' }] }, { symbols: [{ ...stock, extra: true }] },
    { symbols: [symbol] }, { symbols: [stock], fields: ['Not A Field'] }, { symbols: [stock], accountId: 'x' },
  ])('拒绝不完整、未知或多余参数 %o', async (args) => {
    const { dispatch } = setup({ venues: () => ['tencent'] });
    expect(await dispatch('quotes', args)).toMatchObject({ ok: false, code: 'bad-args' });
  });
});

describe('data.read_bars', () => {
  it('按调用工作区读一次 feed，保留时间边界、过期和截断信息', async () => {
    const bar = { time: 2, open: 3, high: 5, low: 3, close: 4 };
    const bars = vi.fn(async () => ({ bars: [{ ...bar, time: 1 }, bar], stale: true, asOf: 7 }));
    const feed = vi.fn(async () => ({ bars }));
    const { dispatch } = setup({ feed });
    const result = await dispatch('bars', { symbol, timeframe: '60m', from: 0, to: 1000, limit: 1 });
    expect(feed).toHaveBeenCalledWith({ ...context, workspace: '/ws' });
    expect(bars).toHaveBeenCalledExactlyOnceWith({ ...symbol, timeframe: '1h', from: 0, to: 1000, limit: 1 });
    expect(result).toMatchObject({ ok: true, result: {
      symbol, timeframe: '1h', bars: [bar], stale: true, asOf: 7, truncated: true,
    } });
  });

  it.each([{ timeframe: 'oops' }, { from: 2, to: 1 }, { limit: 0 }, { limit: 201 }, { from: 0.1 }])(
    '非法窗口在取数前拦下 %o', async (args) => {
      const { dispatch } = setup();
      expect(await dispatch('bars', { symbol, timeframe: '1h', ...args })).toMatchObject({ ok: false, code: 'bad-args' });
    },
  );

  it('取消后不再启动下一次异步读取', async () => {
    const controller = new AbortController();
    const bars = vi.fn();
    const { dispatch } = setup({ feed: async () => { controller.abort(); return { bars }; } });
    expect(await dispatch('bars', { symbol, timeframe: '1h' }, controller.signal)).toMatchObject({ code: 'superseded' });
    expect(bars).not.toHaveBeenCalled();
  });
});

describe('公共行情首帧', () => {
  const trade = { price: 120, amount: 3, timestamp: 100, side: 'sell' };
  it('按合约市场订公开逐笔，首帧早于句柄时仍会停止，过滤额外字段', async () => {
    const stop = vi.fn();
    const subscribe = vi.fn<MuxOpener>(async ({ sink }) => {
      sink.push([{ ...trade, timestamp: 99 }, { ...trade, secret: 'private' }], { replay: true });
      sink.push({ ...trade, price: 130 });
      return { stop };
    });
    const { dispatch } = setup({ mux: () => ({ subscribe }) });
    const result = await dispatch('trades', { symbol, limit: 1 });
    expect(subscribe.mock.calls[0]?.[0]).toMatchObject({
      workspace: '/ws', kind: 'trades',
      key: { venue: symbol.venue, symbol: symbol.ticker, family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, limit: 1 },
    });
    expect(result).toMatchObject({ ok: true, result: { trades: [trade], replay: true, asOf: 100 } });
    expect(JSON.stringify(result)).not.toContain('private');
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('通过共享 broker 只取一次盘口，释放引用并限制每侧档位', async () => {
    const bids = [{ price: 10, volume: 5 }, { price: 9, volume: 10 }];
    const asks = [{ price: 11, volume: 3 }, { price: 12, volume: 4 }];
    const mux = createMuxBroker({
      plan: async ({ key }) => {
        expect(key).toMatchObject({ depth: 1, family: 'stock' });
        return { identity: 'stock', open: async (sink) => {
          sink.push({ bids, asks, asOf: 5, stale: true });
          return { stop() {} };
        } };
      },
    });
    try {
      const { dispatch } = setup({ mux: () => mux });
      expect(await dispatch('orderbook', { symbol: stock, limit: 1 })).toMatchObject({ ok: true, result: {
        symbol: stock, orderbook: { bids: [bids[0]], asks: [asks[0]] }, asOf: 5, stale: true,
      } });
      expect(mux.stats().refs).toBe(0);
    } finally {
      await mux.dispose();
    }
  });

  it('未覆盖和暂时故障分开报告，异常文本不透传', async () => {
    const stop = vi.fn();
    const { dispatch } = setup({ mux: () => ({
      subscribe: async ({ sink, kind }) => {
        sink.error(kind === 'trades' ? 'not-covered' : 'upstream-error', 'token=secret');
        return { stop };
      },
    }) });
    const trades = await dispatch('trades', { symbol });
    expect(trades).toMatchObject({ ok: false, code: 'not-implemented', retryable: false });
    const book = await dispatch('orderbook', { symbol });
    expect(book).toMatchObject({ ok: false, code: 'data-unavailable', retryable: true });
    expect(JSON.stringify([trades, book])).not.toContain('secret');
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('取消后立刻返回并停止晚到的句柄', async () => {
    const controller = new AbortController();
    const stop = vi.fn();
    let release!: (handle: MuxHandle) => void;
    const { dispatch } = setup({ mux: () => ({
      subscribe: ({ signal }) => new Promise((resolve) => {
        release = resolve;
        controller.abort();
        expect(signal.aborted).toBe(true);
      }),
    }) });
    expect(await dispatch('trades', { symbol }, controller.signal)).toMatchObject({ code: 'superseded' });
    release({ stop });
    await Promise.resolve();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('首帧超时也会释放句柄', async () => {
    vi.useFakeTimers();
    try {
      const stop = vi.fn();
      const { dispatch } = setup({ mux: () => ({ subscribe: async () => ({ stop }) }) });
      const pending = dispatch('orderbook', { symbol });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await pending).toMatchObject({ ok: false, code: 'timeout' });
      expect(stop).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
