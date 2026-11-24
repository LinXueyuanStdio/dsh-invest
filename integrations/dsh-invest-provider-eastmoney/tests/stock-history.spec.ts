/**
 * 港美股个股 history：市场号、美股按交易所探测、缓存与错误分类。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { EgressPort, HistoryQuery } from 'dsh-invest';
import {
  eastmoneyOverseasHistoryFacet,
  resetOverseasMarketCache,
} from '../src/host/stock-history.ts';

/** 记录 URL 的出站面；`byMarket` 决定哪个市场号有数据。 */
function fakePort(byMarket: Readonly<Record<number, unknown>>) {
  const urls: string[] = [];
  return {
    urls,
    port: {
      async fetchJson(url: string) {
        urls.push(url);
        const secid = new URL(url).searchParams.get('secid') ?? '';
        const market = Number(secid.split('.')[0]);
        const body = byMarket[market] ?? { rc: 0, data: null };
        return { status: 200, body };
      },
    } as EgressPort,
  };
}

/** 一个日线查询。 */
function query(kind: 'hk' | 'us', symbol: string): HistoryQuery {
  return {
    series: { venue: kind === 'hk' ? 'eastmoney.hk.stock' : 'eastmoney.us.stock', family: 'stock', symbol, timeframe: '1d' },
    from: Date.parse('2026-11-01T00:00:00Z'),
    to: Date.parse('2026-11-30T00:00:00Z'),
    limit: 10,
  };
}

const BODY = {
  rc: 0,
  data: { klines: ['2026-11-19,100,110,111,99,1000,2000', '2026-11-20,110,120,121,109,1200,2400'] },
};

beforeEach(() => {
  resetOverseasMarketCache();
});

describe('eastmoney 港美股个股 history', () => {
  it('港股走 116.<code>', async () => {
    const fake = fakePort({ 116: BODY });
    const page = await eastmoneyOverseasHistoryFacet('hk').fetch(query('hk', '00700'), fake.port);
    expect(fake.urls[0]).toContain('secid=116.00700');
    expect(page.bars).toHaveLength(2);
    expect(page.bars[1]).toMatchObject({ open: 110, high: 121, low: 109, close: 120, volume: 1200 });
  });

  it('美股依次探测 105/106/107，命中后记住市场号', async () => {
    const fake = fakePort({ 106: BODY });
    const facet = eastmoneyOverseasHistoryFacet('us');
    const page = await facet.fetch(query('us', 'baba'), fake.port);
    expect(page.bars).toHaveLength(2);
    expect(fake.urls.map((url) => new URL(url).searchParams.get('secid'))).toEqual(['105.BABA', '106.BABA']);

    // 第二次直接命中 106，不再试 105。
    const again = fakePort({ 106: BODY });
    await facet.fetch(query('us', 'BABA'), again.port);
    expect(again.urls.map((url) => new URL(url).searchParams.get('secid'))).toEqual(['106.BABA']);
  });

  it('三个市场号都没有数据时抛错；坏代码直接拒绝', async () => {
    const facet = eastmoneyOverseasHistoryFacet('us');
    await expect(facet.fetch(query('us', 'NOPE'), fakePort({}).port)).rejects.toThrow();
    await expect(eastmoneyOverseasHistoryFacet('hk').fetch(query('hk', 'AAPL'), fakePort({}).port))
      .rejects.toThrow();
    await expect(facet.fetch(query('us', '00700'), fakePort({}).port)).rejects.toThrow();
  });

  it('429 分类 rate-limited', async () => {
    const facet = eastmoneyOverseasHistoryFacet('us');
    expect(facet.classifyError!(new Error('东方财富美股 K 线返回 HTTP 429。'))).toBe('rate-limited');
  });
});
