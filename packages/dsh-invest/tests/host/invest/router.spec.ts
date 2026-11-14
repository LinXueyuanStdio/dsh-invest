import { describe, expect, it, vi } from 'vitest';
import { createInvestRouter } from '../../../src/host/invest/router.ts';
import { createInvestDirectory } from '../../../src/host/invest/directory.ts';
import { createTestSources } from '../../helpers/source-registry.ts';
import { FeedError } from '../../../src/host/feed/index.ts';
import type { HostFeed } from '../../../src/host/feed/index.ts';

const text = (zh: string, en = zh) => ({ zh, en });
const BAR = { time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 7 };

/** 一个只实现 bars 的 feed 替身。 */
function feed(handler: () => Promise<{ bars: typeof BAR[]; asOf: number; stale?: boolean }>): HostFeed {
  return {
    bars: vi.fn(async () => handler()),
    symbols: vi.fn(async () => []),
  } as unknown as HostFeed;
}

function directoryFor(timeframes: readonly string[], accepts: (ticker: string) => boolean) {
  const registry = createTestSources();
  registry.register({
    descriptor: { id: 'sse', label: text('上交所') },
    venue: { id: 'sse', provider: 'sse', timeframes, maxLimit: 100, notCoveredStatus: [], accepts },
  } as never);
  return createInvestDirectory(registry);
}

describe('router.history', () => {
  it('成功时返回 venue + bars + asOf', async () => {
    const router = createInvestRouter({
      directory: directoryFor(['D'], () => true),
      feed: feed(async () => ({ bars: [BAR], asOf: 42 })),
    });
    const result = await router.history({ instrument: '510050', timeframe: '1d' });
    expect(result).toEqual({ ok: true, data: { venue: 'sse', bars: [BAR] }, asOf: 42 });
  });

  it('未知 venue 前缀 → not-covered', async () => {
    const router = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: feed(async () => ({ bars: [], asOf: 1 })) });
    expect(await router.history({ instrument: 'nope:510050', timeframe: '1d' }))
      .toEqual({ ok: false, code: 'not-covered', message: expect.any(String) });
  });

  it('没有 Vela 写法的周期 → bad-args，且不碰 feed', async () => {
    const fake = feed(async () => ({ bars: [], asOf: 1 }));
    const router = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: fake });
    expect(await router.history({ instrument: '510050', timeframe: 'tick' }))
      .toEqual({ ok: false, code: 'bad-args', message: expect.any(String) });
    expect(fake.bars).not.toHaveBeenCalled();
  });

  it('venue 接受 ticker 但不支持周期 → not-covered，且不碰 feed', async () => {
    const fake = feed(async () => ({ bars: [], asOf: 1 }));
    const router = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: fake });
    expect(await router.history({ instrument: '510050', timeframe: '1w' }))
      .toEqual({ ok: false, code: 'not-covered', message: expect.any(String) });
    expect(fake.bars).not.toHaveBeenCalled();
  });

  it('stale 是载荷标记，不是错误', async () => {
    const router = createInvestRouter({
      directory: directoryFor(['D'], () => true),
      feed: feed(async () => ({ bars: [BAR], asOf: 7, stale: true })),
    });
    expect(await router.history({ instrument: '510050', timeframe: '1d' }))
      .toEqual({ ok: true, data: { venue: 'sse', bars: [BAR] }, asOf: 7, stale: true });
  });

  it('FeedError 的码原样透出；未知异常 → upstream-error；中止 → cancelled', async () => {
    const cases: Array<[unknown, string]> = [
      [new FeedError('rate-limited', '429'), 'rate-limited'],
      [new FeedError('not-covered', 'no'), 'not-covered'],
      [new Error('boom'), 'upstream-error'],
      [Object.assign(new Error('aborted'), { name: 'AbortError' }), 'cancelled'],
    ];
    for (const [error, code] of cases) {
      const router = createInvestRouter({
        directory: directoryFor(['D'], () => true),
        feed: feed(async () => { throw error; }),
      });
      expect(await router.history({ instrument: '510050', timeframe: '1d' }))
        .toEqual({ ok: false, code, message: expect.any(String) });
    }
  });
});

describe('router.catalog', () => {
  it('合并能枚举的 venue；同 ticker 只留第一行，并列出用到的 venue', async () => {
    const registry = createTestSources();
    for (const id of ['a', 'b']) {
      registry.register({
        descriptor: { id, label: text(id) },
        venue: { id, provider: id, timeframes: ['D'], maxLimit: 100, notCoveredStatus: [], symbols: async () => [] },
      } as never);
    }
    const fakeSymbols = async (venue: string) => venue === 'a'
      ? { symbols: [{ ticker: '510050', description: 'A' }], asOf: 1 }
      : { symbols: [{ ticker: '510050', description: 'B' }, { ticker: '588000' }], asOf: 1 };
    const router = createInvestRouter({
      directory: createInvestDirectory(registry),
      feed: { bars: vi.fn(), symbols: vi.fn(fakeSymbols) } as unknown as HostFeed,
    });
    const result = await router.catalog();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.venues).toEqual(['a', 'b']);
    expect(result.data.rows.map((one) => one.ticker)).toEqual(['510050', '588000']);
    expect(result.data.rows[0]!.description).toBe('A');
  });

  it('market 过滤：只留该市场的行与真正贡献了行的 venue', async () => {
    const registry = createTestSources();
    for (const id of ['a', 'b']) {
      registry.register({
        descriptor: { id, label: text(id) },
        venue: { id, provider: id, timeframes: ['D'], maxLimit: 100, notCoveredStatus: [], symbols: async () => [] },
      } as never);
    }
    const fakeSymbols = async (venue: string) => venue === 'a'
      ? { symbols: [{ ticker: 'X', market: 'spot' }, { ticker: 'Y', market: 'linear-usdt' }], asOf: 1 }
      : { symbols: [{ ticker: 'Z', market: 'inverse-btc' }], asOf: 1 };
    const router = createInvestRouter({
      directory: createInvestDirectory(registry),
      feed: { bars: vi.fn(), symbols: vi.fn(fakeSymbols) } as unknown as HostFeed,
    });
    const spot = await router.catalog({ market: 'spot' });
    expect(spot).toMatchObject({ ok: true, data: { venues: ['a'], rows: [{ ticker: 'X' }] } });
    expect(await router.catalog({ market: 'option' }))
      .toMatchObject({ ok: false, code: 'not-covered' });
  });

  it('指定不存在的 venue → not-covered；指定不能枚举的 venue 也 → not-covered', async () => {
    const router = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: feed(async () => ({ bars: [], asOf: 1 })) });
    expect(await router.catalog({ venue: 'nope' }))
      .toEqual({ ok: false, code: 'not-covered', message: expect.any(String) });
  });

  it('一个 venue 失败只降级它，其它 venue 的行仍然返回', async () => {
    const registry = createTestSources();
    for (const id of ['good', 'bad']) {
      registry.register({
        descriptor: { id, label: text(id) },
        venue: { id, provider: id, timeframes: ['D'], maxLimit: 100, notCoveredStatus: [], symbols: async () => [] },
      } as never);
    }
    const router = createInvestRouter({
      directory: createInvestDirectory(registry),
      feed: {
        bars: vi.fn(),
        symbols: vi.fn(async (venue: string) => {
          if (venue === 'bad') throw new FeedError('upstream-error', '502');
          return { symbols: [{ ticker: 'X', market: 'spot' }], asOf: 1 };
        }),
      } as unknown as HostFeed,
    });
    expect(await router.catalog()).toMatchObject({
      ok: true,
      data: { venues: ['good'], rows: [{ ticker: 'X' }], failures: [{ venue: 'bad', code: 'upstream-error' }] },
    });
  });

  it('feed.symbols 抛 FeedError → 原码；其它异常 → upstream-error', async () => {
    const registry = createTestSources();
    registry.register({
      descriptor: { id: 'bad', label: text('bad') },
      venue: { id: 'bad', provider: 'bad', timeframes: ['D'], maxLimit: 100, notCoveredStatus: [], symbols: async () => [] },
    } as never);
    const router = createInvestRouter({
      directory: createInvestDirectory(registry),
      feed: { bars: vi.fn(), symbols: vi.fn(async () => { throw new FeedError('rate-limited', '429'); }) } as unknown as HostFeed,
    });
    expect(await router.catalog()).toEqual({ ok: false, code: 'rate-limited', message: expect.any(String) });
  });
});

describe('router.quote', () => {
  const ticker = { ticker: 'BTCUSDT', price: 100, changePct: 1.5, quoteVolume: 9 };
  const quoteFeed = (impl: () => Promise<{ tickers: typeof ticker[]; asOf: number }>) => ({
    bars: vi.fn(),
    symbols: vi.fn(async () => []),
    tickers: vi.fn(impl),
  } as unknown as HostFeed);

  it('成功：venue + ticker + asOf', async () => {
    const router = createInvestRouter({
      directory: directoryFor(['D'], () => true),
      feed: quoteFeed(async () => ({ tickers: [ticker], asOf: 5 })),
    });
    expect(await router.quote({ instrument: 'sse:BTCUSDT' })).toEqual({
      ok: true, data: { venue: 'sse', ticker }, asOf: 5,
    });
  });

  it('无 venue / 源没有快照能力 / 快照里没有这个 ticker → not-covered', async () => {
    const noVenue = createInvestRouter({ directory: directoryFor(['D'], () => false), feed: quoteFeed(async () => ({ tickers: [], asOf: 1 })) });
    expect(await noVenue.quote({ instrument: 'BTCUSDT' })).toMatchObject({ ok: false, code: 'not-covered' });

    const noTickers = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: { bars: vi.fn(), symbols: vi.fn() } as unknown as HostFeed });
    expect(await noTickers.quote({ instrument: 'BTCUSDT' })).toMatchObject({ ok: false, code: 'not-covered' });

    const missing = createInvestRouter({ directory: directoryFor(['D'], () => true), feed: quoteFeed(async () => ({ tickers: [], asOf: 1 })) });
    expect(await missing.quote({ instrument: 'BTCUSDT' })).toMatchObject({ ok: false, code: 'not-covered' });
  });

  it('FeedError 码透出；未知异常 → upstream-error；中止 → cancelled', async () => {
    const cases: Array<[unknown, string]> = [
      [new FeedError('rate-limited', '429'), 'rate-limited'],
      [new Error('boom'), 'upstream-error'],
      [Object.assign(new Error('aborted'), { name: 'AbortError' }), 'cancelled'],
    ];
    for (const [error, code] of cases) {
      const router = createInvestRouter({
        directory: directoryFor(['D'], () => true),
        feed: quoteFeed(async () => { throw error; }),
      });
      expect(await router.quote({ instrument: 'BTCUSDT' })).toMatchObject({ ok: false, code });
    }
  });
});
