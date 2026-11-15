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

const routerOf = (query: InvestRouter['query']): InvestRouter => ({
  history: vi.fn(),
  catalog: vi.fn(),
  quote: vi.fn(),
  query,
  coverage: vi.fn(),
  open: vi.fn(),
  noteError: vi.fn(),
  stats: emptyStats,
});

describe('createRouterQueryFacade', () => {
  it('bars 走 Router.query：Vela 周期翻成契约层，信封与旧顶层字段并存', async () => {
    const { feed } = feedOf();
    const query = vi.fn(async () => ({
      ok: true as const,
      data: {
        venue: 'sse',
        ticker: '510050',
        timeframe: '60m' as const,
        bars: [bar],
        source: 'mixed' as const,
      },
      asOf: 5,
      stale: true as const,
    }));
    const facade = createRouterQueryFacade(routerOf(query), feed);
    const result = await facade.bars({
      venue: 'sse', ticker: '510050', timeframe: '60', from: 1, to: 2, limit: 3, session: 'extended',
    });
    expect(query).toHaveBeenCalledWith({
      instrument: 'sse:510050', timeframe: '60m', from: 1, to: 2, limit: 3, session: 'extended',
    });
    expect(result).toEqual({
      ok: true,
      data: { venue: 'sse', bars: [bar] },
      bars: [bar],
      asOf: 5,
      stale: true,
    });
  });

  it('契约层没有对应档位的旧周期（1q/tick）回落 feed.bars', async () => {
    const { feed, bars } = feedOf();
    const query = vi.fn();
    const facade = createRouterQueryFacade(routerOf(query as never), feed);
    await facade.bars({ venue: 'sse', ticker: '510050', timeframe: '1q' });
    expect(query).not.toHaveBeenCalled();
    expect(bars).toHaveBeenCalledTimes(1);
  });

  it('Router 的失败码折回 FeedError；cancelled 按 upstream-error 落地', async () => {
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
    expect(error.code).toBe('upstream-error');
  });

  it('非 bars 路径原样透传（symbols/tickers/calendar）', async () => {
    const { feed, symbols } = feedOf();
    const facade = createRouterQueryFacade(routerOf(vi.fn() as never), feed);
    await facade.symbols!('sse');
    expect(symbols).toHaveBeenCalledWith('sse');
  });
});
