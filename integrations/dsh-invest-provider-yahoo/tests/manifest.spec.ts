import { describe, expect, it } from 'vitest';
import type { EgressPort, HistoryQuery } from 'dsh-invest';
import { yahooManifests } from '../src/shared/manifest.ts';
import { yahooHistoryFacet } from '../src/host/venue.ts';
import {
  yahooIndexAccepts,
  yahooIndexSymbolOf,
  yahooWorldIndexAccepts,
  yahooWorldIndexSymbolOf,
} from '../src/host/symbol.ts';

const NOW = Date.UTC(2026, 10, 25, 12);

const body = {
  chart: {
    result: [{
      timestamp: [Math.floor((NOW - 120_000) / 1000), Math.floor((NOW - 60_000) / 1000)],
      indicators: {
        quote: [{
          open: [100, 101], high: [101, 102], low: [99, 100], close: [100.5, 101.5], volume: [10, 20],
        }],
      },
    }],
    error: null,
  },
};

const port: EgressPort = { async fetchJson() { return { status: 200, body }; } };

describe('yahooManifests', () => {
  const manifests = yahooManifests();

  const INDEX = 7;
  const WORLD_INDEX = 8;

  it('所有 venue 的 id 与顺序', () => {
    expect(manifests.map((one) => one.id)).toEqual([
      'yahoo.us', 'yahoo.hk', 'yahoo.cn', 'yahoo.jp', 'yahoo.kr', 'yahoo.tw', 'yahoo.in',
      'yahoo.index', 'yahoo.index.world', 'yahoo.eu',
      'yahoo.ca', 'yahoo.au', 'yahoo.uk', 'yahoo.sg', 'yahoo.br', 'yahoo.ch', 'yahoo.fx', 'yahoo.crypto',
    ]);
  });

  it('caps 按市场一致且不撒谎', () => {
    for (const manifest of manifests.slice(0, INDEX)) {
      expect(manifest.facets.history!.caps).toEqual({
        timeframes: ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'],
        pageSize: 2000,
        adjust: ['none'],
        planes: { stock: `stock:${manifest.id.slice('yahoo.'.length)}` },
      });
    }
    expect(manifests[INDEX]!.facets.history!.caps.planes).toEqual({ stock: 'index:us' });
    expect(manifests[WORLD_INDEX]!.facets.history!.caps.planes).toEqual({ stock: 'index:world' });
  });

  it('指数 venue 认 ^GSPC / GSPC', () => {
    expect(yahooIndexSymbolOf('GSPC')).toBe('^GSPC');
    expect(yahooIndexSymbolOf('DX-Y.NYB')).toBe('DX-Y.NYB');
    expect(yahooIndexSymbolOf('YAHOO:dx-y.nyb')).toBe('DX-Y.NYB');
    expect(yahooIndexSymbolOf('DX-Y.BAD')).toBeUndefined();
    expect(yahooIndexSymbolOf('^GSPC')).toBe('^GSPC');
    expect(yahooIndexAccepts('^DJI')).toBe(true);
    expect(manifests[INDEX]!.markets[0]!.symbols).toMatchObject({ matches: expect.any(Function) });
    expect(manifests[INDEX]!.facets.history!.caps.planes).toEqual({ stock: 'index:us' });
  });

  it.each(['DX-Y.NYB', '^TNX'])('跨资产 %s 的历史接口保留原代码', async (symbol) => {
    const page = await manifests[INDEX]!.facets.history!.fetch({
      series: { venue: 'yahoo.index', family: 'stock', symbol, timeframe: '1d' },
      from: NOW - 2 * 86_400_000, to: NOW, limit: 2,
    } as HistoryQuery, {
      async fetchJson(url) {
        expect(decodeURIComponent(new URL(url).pathname)).toBe('/v8/finance/chart/' + symbol);
        return { status: 200, body };
      },
    });
    expect(page.bars.length).toBeGreaterThan(0);
  });

  it('全球指数 venue 认带地区后缀的代码并带时钟', () => {
    expect(yahooWorldIndexSymbolOf('N225.JP')).toBe('^N225');
    expect(yahooWorldIndexAccepts('N225.JP')).toBe(true);
    expect(yahooWorldIndexAccepts('N225')).toBe(false);
    expect(manifests[WORLD_INDEX]!.markets[0]!.clocks?.['.JP']?.timezone).toBe('Asia/Tokyo');
    expect(manifests[WORLD_INDEX]!.markets[0]!.clocks?.['.US']?.timezone).toBe('America/New_York');
  });

  it('history 真的接上了上游（不是空桩）', async () => {
    /*
     * 1m 的保留期是相对**现在**的 7 天：直接拿 manifest 里的 facet 会让固定窗口
     * 随真实时钟漂出保留期（空页）。所以钉住 now。
     */
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const page = await facet.fetch({
      series: { venue: 'yahoo.us', family: 'stock', symbol: 'AAPL', timeframe: '1m' },
      from: NOW - 3_600_000,
      to: NOW,
      limit: 2,
    } as HistoryQuery, port);
    expect(page.bars).toHaveLength(2);
  });

  it('股票市场的展示名能区分市场', () => {
    expect(yahooManifests().map((one) => one.display.zh))
      .toEqual([
        'Yahoo 美股', 'Yahoo 港股', 'Yahoo A 股', 'Yahoo 日股',
        'Yahoo 韩股', 'Yahoo 台股', 'Yahoo 印度股', 'Yahoo 美股指数', 'Yahoo 全球指数', 'Yahoo 欧元区股票',
        'Yahoo 加拿大股票', 'Yahoo 澳大利亚股票', 'Yahoo 英国股票', 'Yahoo 新加坡股票',
        'Yahoo 巴西股票', 'Yahoo 瑞士股票', 'Yahoo 外汇', 'Yahoo 加密货币',
      ]);
  });

  it('时钟按市场分派', () => {
    const clockOf = (index: number): string => manifests[index]!.markets[0]!.clock!.timezone;
    expect([0, 1, 2, 3, 4, 5, 6].map(clockOf)).toEqual([
      'America/New_York', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo',
      'Asia/Seoul', 'Asia/Taipei', 'Asia/Kolkata',
    ]);
  });
});
