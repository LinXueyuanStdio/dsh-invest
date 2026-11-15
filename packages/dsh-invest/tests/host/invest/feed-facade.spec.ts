import { describe, expect, it, vi } from 'vitest';
import { createRouterQueryFacade } from '../../../src/host/invest/feed-facade.ts';
import type { InvestRouter, RouterStats } from '../../../src/host/invest/router.ts';
import { FeedError, type HostFeed } from '../../../src/host/feed/index.ts';

const bar = { time: 1, open: 1, high: 1, low: 1, close: 1 };

function feedOf(bars = vi.fn(async () => ({ bars: [bar], asOf: 1 }))) {
  const symbols = vi.fn(async () => ({ symbols: [], asOf: 1 }));
  return { feed: { bars, symbols } as unknown as HostFeed, bars, symbols };
}

const emptyStats = (): RouterStats => ({ hitLake: 0, hitCache: 0, upstream: 0, singleFlight: 0, errors: { 'bad-args': 0, 'not-covered': 0, 'rate-limited': 0, 'upstream-error': 0, cancelled: 0 } });

const routerOf = (history: InvestRouter['history']): InvestRouter => ({
  history,
  catalog: vi.fn(),
  quote: vi.fn(),
  query: vi.fn(),
  coverage: vi.fn(),
  open: vi.fn(),
  noteError: vi.fn(),
  stats: emptyStats,
});

describe('createRouterQueryFacade', () => {
  it('bars 走 Router.history：Vela 周期翻成契约层，信封/顶层带 stale 与 truncated', async () => {
    const { feed } = feedOf();
    const history = vi.fn(async () => ({
      ok: true as const,
      data: { venue: 'sse', bars: [bar], truncated: true as const },
      asOf: 5,
      stale: true as const,
    }));
    const facade = createRouterQueryFacade(routerOf(history), feed);
    const result = await facade.bars({
      venue: 'sse', ticker: '510050', timeframe: '60', from: 1, to: 2, limit: 30, session: 'extended',
    });
    expect(history).toHaveBeenCalledWith({
      instrument: 'sse:510050', timeframe: '60m', from: 1, to: 2, limit: 30, session: 'extended',
    });
    // 两条形状并存：旧顶层字段 + 新信封；truncated 两边都有，旧客户端也看得见。
    expect(result).toEqual({
      ok: true,
      data: { venue: 'sse', bars: [bar] },
      bars: [bar],
      asOf: 5,
      stale: true,
      truncated: true,
    });
  });

  it('market 拼进 instrument（与 /router 的 ticker 前缀同一条身份轴）', async () => {
    const { feed } = feedOf();
    const history = vi.fn(async () => ({
      ok: true as const,
      data: { venue: 'binance', bars: [] },
      asOf: 1,
    }));
    await createRouterQueryFacade(routerOf(history), feed).bars({
      venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt', timeframe: '60',
    });
    expect(history).toHaveBeenCalledWith(expect.objectContaining({
      instrument: 'binance:linear-usdt:BTCUSDT',
    }));
  });

  it('空区间仍是成功（与 /router/history 同语义，不折 404）', async () => {
    const history = vi.fn(async () => ({
      ok: true as const,
      data: { venue: 'sse', bars: [] },
      asOf: 1,
    }));
    const result = await createRouterQueryFacade(routerOf(history), feedOf().feed)
      .bars({ venue: 'sse', ticker: '510050', timeframe: 'D', from: 1, to: 2 });
    expect(result).toMatchObject({ ok: true, data: { venue: 'sse', bars: [] }, bars: [], asOf: 1 });
  });

  it('契约层没有对应档位的旧周期（1q/tick）回落 feed.bars', async () => {
    const { feed, bars } = feedOf();
    const history = vi.fn();
    const facade = createRouterQueryFacade(routerOf(history as never), feed);
    await facade.bars({ venue: 'sse', ticker: '510050', timeframe: '1q' });
    expect(history).not.toHaveBeenCalled();
    expect(bars).toHaveBeenCalledTimes(1);
  });

  it('Router 的失败码折回 FeedError；cancelled 保留为 cancelled（与 /router 一样落 499）', async () => {
    const { feed } = feedOf();
    const notCovered = createRouterQueryFacade(routerOf(async () => ({
      ok: false as const, code: 'not-covered' as const, message: 'x',
    })), feed);
    await expect(notCovered.bars({ venue: 'sse', ticker: 'X', timeframe: 'D' }))
      .rejects.toMatchObject({ code: 'not-covered' });

    const cancelled = createRouterQueryFacade(routerOf(async () => ({
      ok: false as const, code: 'cancelled' as const, message: 'aborted',
    })), feed);
    const error = await cancelled.bars({ venue: 'sse', ticker: 'X', timeframe: 'D' }).catch((one) => one);
    expect(error).toBeInstanceOf(FeedError);
    expect(error.code).toBe('cancelled');
    // Router 的 counted() 已经记过这次失败，路由层不能再加一次。
    expect(error.counted).toBe(true);
  });

  it('非 bars 路径原样透传（symbols/tickers/calendar）', async () => {
    const { feed, symbols } = feedOf();
    const facade = createRouterQueryFacade(routerOf(vi.fn() as never), feed);
    await facade.symbols!('sse');
    expect(symbols).toHaveBeenCalledWith('sse');
  });
});
