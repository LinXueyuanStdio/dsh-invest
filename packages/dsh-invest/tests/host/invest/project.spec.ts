import { describe, expect, it } from 'vitest';
import { projectSource } from '../../../src/host/invest/project.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';
import type { HistoryFacet } from '../../../src/shared/invest/manifest.ts';
import { epochMs } from '../../../src/shared/market/time.ts';

const port = { fetchJson: async () => ({ status: 200, body: {} }) };

/** 换掉 history 的一个字段，同时不动 readonly 的 manifest。 */
function withHistory(patch: Partial<HistoryFacet>): ReturnType<typeof sampleManifest> {
  const base = sampleManifest();
  return sampleManifest({ facets: { ...base.facets, history: { ...base.facets.history!, ...patch } } });
}

describe('projectSource', () => {
  it('descriptor 来自 manifest，venue 的周期翻回 Vela', () => {
    const reg = projectSource(sampleManifest());
    expect(reg.descriptor.id).toBe('sse');
    expect(reg.descriptor.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(reg.venue?.id).toBe('sse');
    expect(reg.venue?.timeframes).toEqual(['D', 'W', 'M']);
    expect(reg.venue?.accepts?.('510050')).toBe(true);
    expect(reg.venue?.accepts?.('000001')).toBe(false);
  });
  it('bars 适配器把 FeedQuery 翻成 HistoryQuery，再把 Bar 翻回 FeedBar', async () => {
    const seen: unknown[] = [];
    const m = withHistory({
      fetch: async (q) => {
        seen.push(q);
        return { bars: [{ eventTime: epochMs(1000), open: 1, high: 2, low: 0.5, close: 1.5, volume: 7 }] };
      },
    });
    const bars = await projectSource(m).venue!.bars!(
      { ticker: '510050', timeframe: 'D', from: 0, to: 2000, limit: 10 },
      { fetchJson: port.fetchJson },
    );
    expect(seen).toEqual([{
      series: { venue: 'sse', family: 'etf', symbol: '510050', timeframe: '1d', adjust: 'none' },
      from: 0, to: 2000, limit: 10,
    }]);
    expect(bars).toEqual([{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 7 }]);
  });
  it('目录行翻成 VenueSymbol（clock 随市场带上）', async () => {
    const base = sampleManifest();
    const m = sampleManifest({
      facets: { ...base.facets, catalog: { caps: {}, list: async () => [{ ticker: '510050', description: '50ETF', type: 'etf' }] } },
    });
    const rows = await projectSource(m).venue!.symbols!({ fetchJson: port.fetchJson });
    expect(rows[0]).toMatchObject({ ticker: '510050', description: '50ETF', type: 'etf', market: 'etf' });
    expect(rows[0]!.clock).toEqual(m.markets[0]!.clock);
  });
  it('分类器来自切面', () => {
    const m = withHistory({ classifyError: () => 'rate-limited' });
    expect(projectSource(m).venue!.classifyError!(new Error('429'))).toBe('rate-limited');
  });
  it('caps.adjust 只有 qfq → 旧 Venue 默认请求 qfq（它没有 adjust 轴）', async () => {
    const base = sampleManifest();
    const seen: unknown[] = [];
    const m = sampleManifest({
      facets: {
        ...base.facets,
        history: {
          ...base.facets.history!,
          caps: { ...base.facets.history!.caps, adjust: ['qfq'] },
          fetch: async (q) => { seen.push(q); return { bars: [] }; },
        },
      },
    });
    await projectSource(m).venue!.bars!(
      { ticker: '510050', timeframe: 'D', from: 0, to: 1, limit: 10 },
      { fetchJson: port.fetchJson },
    );
    expect((seen[0] as { series: { adjust: string } }).series.adjust).toBe('qfq');
  });
  it('caps.markets 不含该市场 → 对应切面不挂到旧 Venue 上', () => {
    const base = sampleManifest();
    const m = sampleManifest({
      facets: {
        catalog: { ...base.facets.catalog!, caps: { markets: [] } },
        history: { ...base.facets.history!, caps: { ...base.facets.history!.caps, markets: [] } },
      },
    });
    expect(projectSource(m).venue?.bars).toBeUndefined();
    expect(projectSource(m).venue?.symbols).toBeUndefined();
    expect(projectSource(m).venue?.timeframes).toEqual([]);
  });
  it('credentials 从旧 Venue.bars 透传到 history.fetch', async () => {
    const seen: Array<Readonly<Record<string, string>> | undefined> = [];
    const m = withHistory({ fetch: async (q) => { seen.push(q.credentials); return { bars: [] }; } });
    await projectSource(m).venue!.bars!(
      { ticker: '510050', timeframe: 'D', from: 0, to: 1, limit: 10, credentials: { appKey: 'k' } },
      { fetchJson: port.fetchJson },
    );
    expect(seen).toEqual([{ appKey: 'k' }]);
  });

  it('session 从旧 Venue.bars 透传到 history.fetch', async () => {
    const seen: Array<string | undefined> = [];
    const m = withHistory({ fetch: async (q) => { seen.push(q.session); return { bars: [] }; } });
    await projectSource(m).venue!.bars!(
      { ticker: '510050', timeframe: 'D', from: 0, to: 1, limit: 10, session: 'extended' },
      { fetchJson: port.fetchJson },
    );
    expect(seen).toEqual(['extended']);
  });

  it('Bar.amount 映射回旧 FeedBar.quoteVolume（成交额不能丢）', async () => {
    const m = withHistory({
      fetch: async () => ({ bars: [{ eventTime: epochMs(1), open: 1, high: 1, low: 1, close: 1, amount: 7 }] }),
    });
    const bars = await projectSource(m).venue!.bars!(
      { ticker: '510050', timeframe: 'D', from: 0, to: 1, limit: 10 },
      { fetchJson: port.fetchJson },
    );
    expect(bars[0]!.quoteVolume).toBe(7);
  });

  it('多市场：accepts 是并集，bars 按 ticker 选唯一市场', async () => {
    const base = sampleManifest();
    const seen: unknown[] = [];
    const manifest = sampleManifest({
      markets: [
        { ...base.markets[0]!, family: 'spot', symbols: { matches: (t) => !t.includes(':') } },
        { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, symbols: { matches: (t) => t.includes(':') } },
      ],
      facets: {
        ...base.facets,
        history: { ...base.facets.history!, fetch: async (q) => { seen.push(q.series); return { bars: [] }; } },
      },
    });
    const venue = projectSource(manifest).venue!;
    expect(venue.accepts!('BTC/USDT')).toBe(true);
    expect(venue.accepts!('BTC/USDT:USDT')).toBe(true);
    await venue.bars!({ ticker: 'BTC/USDT:USDT', timeframe: 'D', from: 0, to: 1, limit: 10 }, { fetchJson: port.fetchJson });
    expect((seen[0] as { family: string }).family).toBe('perp');
  });

  it('多市场：同一 ticker 被两个市场接受 → bad-args，不猜第一个', async () => {
    const base = sampleManifest();
    const manifest = sampleManifest({
      markets: [
        { ...base.markets[0]!, family: 'spot', symbols: { matches: () => true } },
        { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, symbols: { matches: () => true } },
      ],
    });
    const venue = projectSource(manifest).venue!;
    await expect(venue.bars!({ ticker: 'BTCUSDT', timeframe: 'D', from: 0, to: 1, limit: 10 }, { fetchJson: port.fetchJson }))
      .rejects.toMatchObject({ code: 'bad-args' });
  });

  it('时钟：全部一致才保留，否则省略', () => {
    const base = sampleManifest();
    const perp = { ...base.markets[0]!, family: 'perp' as const, contract: { margin: 'linear' as const, settle: 'USDT' } };
    expect(projectSource(sampleManifest({ markets: [base.markets[0]!, perp] })).venue?.clock).toBeDefined();
    const different = { ...perp, clock: { timezone: 'UTC', sessions: [{ open: '00:00', close: '23:59' }] } };
    expect(projectSource(sampleManifest({ markets: [base.markets[0]!, different] })).venue?.clock).toBeUndefined();
  });

  it('多市场目录合并：同 ticker 首行胜出，各带自己的时钟', async () => {
    const base = sampleManifest();
    const spot = { ...base.markets[0]!, family: 'spot' as const, symbols: { matches: (t: string) => !t.includes(':') } };
    const perpClock = { timezone: 'UTC', sessions: [{ open: '00:00', close: '23:59' }] };
    const perp = {
      ...base.markets[0]!,
      family: 'perp' as const,
      contract: { margin: 'linear' as const, settle: 'USDT' },
      symbols: { matches: (t: string) => t.includes(':') },
      clock: perpClock,
    };
    const manifest = sampleManifest({
      markets: [spot, perp],
      facets: {
        catalog: {
          caps: {},
          list: async (market) => market === 'spot'
            ? [{ ticker: 'X', description: 'spot-X' }]
            : [{ ticker: 'X', description: 'perp-X' }, { ticker: 'Y', description: 'perp-Y' }],
        },
        history: base.facets.history!,
      },
    });
    const rows = await projectSource(manifest).venue!.symbols!({ fetchJson: port.fetchJson });
    expect(rows.map((row) => row.ticker)).toEqual(['X', 'Y']);
    expect(rows[0]).toMatchObject({ description: 'spot-X', clock: spot.clock });
    expect(rows[1]!.clock).toEqual(perpClock);
  });

  it('snapshot 切面投影到 tickersRead（有端口、带 asOf）', async () => {
    const base = sampleManifest();
    const manifest = sampleManifest({
      facets: {
        ...base.facets,
        snapshot: {
          caps: {},
          read: async () => ({ tickers: [{ ticker: 'X', price: 1 }], asOf: 9 }),
        },
      },
    });
    const venue = projectSource(manifest).venue!;
    expect(venue.tickersRead).toBeTypeOf('function');
    expect(await venue.tickersRead!({ fetchJson: port.fetchJson })).toEqual({
      tickers: [{ ticker: 'X', price: 1 }],
      asOf: 9,
    });
  });

  it('未知切面键拒绝', () => {
    const base = sampleManifest();
    expect(() => projectSource(sampleManifest({ facets: { ...base.facets, orders: {} } as never }))).toThrow(/unsupported/);
  });
});

describe('projectSource 的湖热读映射', () => {
  it('facets.lake.map → Venue.lake，周期从契约层翻成湖周期', () => {
    const base = sampleManifest();
    const m = sampleManifest({
      facets: {
        ...base.facets,
        lake: {
          caps: { markets: ['etf'], kinds: ['trade'], weightPerMinute: 60 },
          map: { venue: 'sse', marketType: 'etf', ticker: (ticker) => ticker.toLowerCase() },
          create: () => ({ id: 'sse', marketTypes: ['etf'], kinds: ['trade'], bars: {} }) as never,
        },
      },
    });
    const lake = projectSource(m).venue!.lake!;
    expect(lake.venue).toBe('sse');
    expect(lake.marketType).toBe('etf');
    expect(lake.ticker('510050')).toBe('510050');
    expect(lake.timeframe('60')).toBe('1h');
    expect(lake.timeframe('D')).toBe('1d');
    // 湖没有周/月；不允许的周期必须返回 undefined，让读路径直接走上游。
    expect(lake.timeframe('W')).toBeUndefined();
  });

  it('没有 map 的湖切面只回填，不伪造热读身份', () => {
    const base = sampleManifest();
    const m = sampleManifest({
      facets: {
        ...base.facets,
        lake: {
          caps: { markets: ['etf'], kinds: ['trade'], weightPerMinute: 60, backfillOnly: true },
          create: () => ({ id: 'sse', marketTypes: ['etf'], kinds: ['trade'], bars: {} }) as never,
        },
      },
    });
    expect(projectSource(m).venue!.lake).toBeUndefined();
  });
});

describe('projectSource 的逐标的时钟', () => {
  it('MarketDecl.clocks 投影成 Venue.clockOf（后缀大小写/带点都认）', () => {
    const base = sampleManifest();
    const m = sampleManifest({
      markets: [{
        ...base.markets[0]!,
        clocks: {
          '.HK': { timezone: 'Asia/Hong_Kong', sessions: [{ open: '09:30', close: '16:00' }] },
          US: { timezone: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }] },
        },
      }],
    });
    const venue = projectSource(m).venue!;
    expect(venue.clockOf!('700.HK')?.timezone).toBe('Asia/Hong_Kong');
    expect(venue.clockOf!('AAPL.US')?.timezone).toBe('America/New_York');
    expect(venue.clockOf!('510050')).toBeUndefined();
  });
});
