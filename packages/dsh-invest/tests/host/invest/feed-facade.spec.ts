import { describe, expect, it, vi } from 'vitest';
import { createRouterBackedFeed } from '../../../src/host/invest/feed-facade.ts';
import type { InvestRouter } from '../../../src/host/invest/router.ts';
import { FeedError, type HostFeed } from '../../../src/host/feed/index.ts';

const bar = { time: 1, open: 1, high: 1, low: 1, close: 1 };

function feedOf(bars = vi.fn(async () => ({ bars: [bar], asOf: 1 }))) {
  const symbols = vi.fn(async () => ({ symbols: [], asOf: 1 }));
  return { feed: { bars, symbols } as unknown as HostFeed, bars, symbols };
}

const routerOf = (history: InvestRouter['history']): InvestRouter => ({
  history,
  catalog: vi.fn(),
  quote: vi.fn(),
});

describe('createRouterBackedFeed', () => {
  it('bars 走 Router：Vela 周期翻成契约层，响应形状不变', async () => {
    const { feed } = feedOf();
    const history = vi.fn(async () => ({
      ok: true as const,
      data: { venue: 'sse', bars: [bar] },
      asOf: 5,
      stale: true as const,
    }));
    const facade = createRouterBackedFeed(routerOf(history), feed);
    const result = await facade.bars({
      venue: 'sse', ticker: '510050', timeframe: '60', from: 1, to: 2, limit: 3, session: 'extended',
    });
    expect(history).toHaveBeenCalledWith({
      instrument: 'sse:510050', timeframe: '60m', from: 1, to: 2, limit: 3, session: 'extended',
    });
    expect(result).toEqual({ bars: [bar], asOf: 5, stale: true });
  });

  it('契约层没有对应档位的旧周期（1q/tick）回落 feed.bars', async () => {
    const { feed, bars } = feedOf();
    const history = vi.fn();
    const facade = createRouterBackedFeed(routerOf(history as never), feed);
    await facade.bars({ venue: 'sse', ticker: '510050', timeframe: '1q' });
    expect(history).not.toHaveBeenCalled();
    expect(bars).toHaveBeenCalledTimes(1);
  });

  it('Router 的失败码折回 FeedError；cancelled 按 upstream-error 落地', async () => {
    const { feed } = feedOf();
    const notCovered = createRouterBackedFeed(routerOf(async () => ({
      ok: false as const, code: 'not-covered' as const, message: 'x',
    })), feed);
    await expect(notCovered.bars({ venue: 'sse', ticker: 'X', timeframe: 'D' }))
      .rejects.toMatchObject({ code: 'not-covered' });

    const cancelled = createRouterBackedFeed(routerOf(async () => ({
      ok: false as const, code: 'cancelled' as const, message: 'aborted',
    })), feed);
    const error = await cancelled.bars({ venue: 'sse', ticker: 'X', timeframe: 'D' }).catch((one) => one);
    expect(error).toBeInstanceOf(FeedError);
    expect(error.code).toBe('upstream-error');
  });

  it('非 bars 路径原样透传（symbols/tickers/calendar）', async () => {
    const { feed, symbols } = feedOf();
    const facade = createRouterBackedFeed(routerOf(vi.fn() as never), feed);
    await facade.symbols!('sse');
    expect(symbols).toHaveBeenCalledWith('sse');
  });
});
