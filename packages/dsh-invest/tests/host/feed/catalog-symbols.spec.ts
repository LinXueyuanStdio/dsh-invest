import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings.ts';
import { createHostFeed, createHostFeedFor, type Venue } from '../../../src/host/feed/index.ts';

const venue: Venue = {
  id: 'sse',
  provider: 'sse',
  timeframes: ['1d'],
  maxLimit: 5000,
  markets: ['etf'],
  notCoveredStatus: [],
  accepts: () => true,
  symbolsRequest: () => ({ url: 'https://example.test/symbols' }),
  parseSymbols: () => [{ ticker: 'UPSTREAM' }],
};

describe('catalogSymbols', () => {
  it('通过工作区构建时优先使用目录快照，未命中才使用同一出站端口', async () => {
    let calls = 0;
    let asOf = Date.now();
    const feed = createHostFeedFor(DEFAULT_SETTINGS, {
      pluginVenues: [venue],
      workspaceFetchJson: async () => { calls += 1; return { status: 200, body: {} }; },
      catalogSymbols: async () => ({ asOf, symbols: [{ ticker: '510050' }] }),
    });
    expect((await feed.symbols('sse')).symbols[0]?.ticker).toBe('510050');
    expect(calls).toBe(0);
    asOf -= 3_600_000;
    expect((await feed.symbols('sse')).symbols[0]?.ticker).toBe('UPSTREAM');
    expect(calls).toBe(1);
  });

  it('有目录快照时不打上游，并保留 market 轴', async () => {
    let calls = 0;
    const feed = createHostFeed({
      fetchJson: async () => { calls += 1; return { status: 200, body: {} }; },
      venues: [venue],
      now: () => 43,
      catalogSymbols: async () => ({
        asOf: 42,
        symbols: [{ ticker: '510050', market: 'etf', description: '50ETF' }],
      }),
    });
    const result = await feed.symbols('sse');
    expect(calls).toBe(0);
    expect(result.asOf).toBe(42);
    expect(result.symbols[0]).toMatchObject({ ticker: '510050', market: 'etf' });
  });

  it('不以单个市场的快照覆盖多市场目录', async () => {
    const feed = createHostFeedFor(DEFAULT_SETTINGS, {
      pluginVenues: [{ ...venue, markets: ['etf', 'stock'] }],
      workspaceFetchJson: async () => ({ status: 200, body: {} }),
      catalogSymbols: async () => ({ asOf: Date.now(), symbols: [{ ticker: '510050', market: 'etf' }] }),
    });
    expect((await feed.symbols('sse')).symbols[0]?.ticker).toBe('UPSTREAM');
  });

  it('没有快照时回落旧路径', async () => {
    let calls = 0;
    const feed = createHostFeed({
      fetchJson: async () => { calls += 1; return { status: 200, body: {} }; },
      venues: [venue],
      catalogSymbols: async () => undefined,
    });
    expect((await feed.symbols('sse')).symbols[0]?.ticker).toBe('UPSTREAM');
    expect(calls).toBe(1);
  });
});
