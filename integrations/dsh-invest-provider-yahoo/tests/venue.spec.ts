import { describe, expect, it } from 'vitest';
import type { EgressPort, HistoryQuery } from 'dsh-invest';
import { YahooError } from '../src/host/parse.ts';
import { yahooHistoryFacet } from '../src/host/venue.ts';
import { yahooManifests } from '../src/shared/manifest.ts';

const NOW = Date.UTC(2026, 10, 25, 12);

it.each([
  ['hk', '2026-02-17'], ['jp', '2026-01-01'], ['kr', '2026-07-17'],
  ['tw', '2026-02-12'], ['in', '2026-01-26'],
])('日线下载沿用 %s 市场的休市日', (market, date) => {
  const venue = yahooManifests().find((entry) => entry.id === 'yahoo.' + market)!;
  const holidays = venue.facets.lake!.caps.calendars?.['stock']?.holidays;
  expect(holidays).toContain(date);
  expect(holidays).not.toContain('2026-12-24');
  expect(holidays?.some((day) => day.startsWith('2027-'))).toBe(true);
});

it('美股日线可按目录下载单日，保留收盘数据，限流不记为空页', async () => {
  const port = fakePort(() => ({ status: 200, body: bodyFrom([{ t: NOW, close: 101 }]) }));
  const lake = yahooManifests().find((venue) => venue.id === 'yahoo.us')!.facets.lake!;
  const reserved = lake.map!.ticker!('CON');
  expect(reserved).not.toBe('CON');
  expect(lake.map!.canonical!(reserved)).toBe('CON');
  const driver = lake.create(port);
  if (!('bars' in driver)) throw new Error('expected one driver');
  expect(driver).toMatchObject({ timeframes: ['1d'], calendar: { timezone: 'America/New_York' } });
  expect(await driver.bars.listInstruments()).toContainEqual(expect.objectContaining({ symbol: 'AAPL' }));
  const date = Date.UTC(2026, 10, 25);
  const request = {
    venue: 'yahoo.us', marketType: 'stock', kind: 'trade', tf: '1d',
    symbol: 'AAPL', from: date, to: date, limit: 1,
  } as const;
  expect((await driver.bars.fetchBars(request)).records).toMatchObject([{ eventTime: date, close: 101 }]);
  await expect(driver.bars.fetchBars({ ...request, tf: '1m' })).rejects.toThrow();
  expect(driver.bars.classifyError(new Error('HTTP 429'))).toEqual({ kind: 'rate-limit' });
  expect(port.calls).toHaveLength(1);
});

/** 造一个带 `count` 根、每根 `stepMs` 的响应。 */
/** 用显式的行造响应（去重/裁剪用）。 */
function bodyFrom(rows: { t: number; open?: number; close?: number }[]): unknown {
  return {
    chart: {
      result: [{
        timestamp: rows.map((row) => Math.floor(row.t / 1000)),
        indicators: {
          quote: [{
            open: rows.map((row) => row.open ?? 100),
            high: rows.map((row) => (row.open ?? 100) + 1),
            low: rows.map((row) => (row.open ?? 100) - 1),
            close: rows.map((row) => row.close ?? 100.5),
            volume: rows.map(() => 10),
          }],
        },
      }],
      error: null,
    },
  };
}

function bodyOf(count: number, end: number, stepMs = 60_000): unknown {
  const timestamp: number[] = [];
  const open: number[] = [];
  const high: number[] = [];
  const low: number[] = [];
  const close: number[] = [];
  const volume: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const seconds = Math.floor((end - (count - 1 - index) * stepMs) / 1000);
    timestamp.push(seconds);
    open.push(100 + index);
    high.push(101 + index);
    low.push(99 + index);
    close.push(100.5 + index);
    volume.push(1000 + index);
  }
  return { chart: { result: [{ timestamp, indicators: { quote: [{ open, high, low, close, volume }] } }], error: null } };
}

interface FakePort extends EgressPort {
  readonly calls: { url: string; headers?: Record<string, string> }[];
}

function fakePort(respond: (url: string) => { status: number; body: unknown }): FakePort {
  const calls: FakePort['calls'] = [];
  return {
    calls,
    async fetchJson(url, init) {
      calls.push({ url, ...(init?.headers === undefined ? {} : { headers: { ...init.headers } }) });
      return respond(url);
    },
  };
}

const query = (overrides: Partial<HistoryQuery['series']> = {}, window: { from?: number; to?: number; limit?: number } = {}): HistoryQuery => ({
  series: { venue: 'yahoo.us', family: 'stock', symbol: 'AAPL', timeframe: '1m', ...overrides } as HistoryQuery['series'],
  from: window.from ?? NOW - 3_600_000,
  to: window.to ?? NOW,
  limit: window.limit ?? 10,
});

describe('yahooHistoryFacet', () => {
  it('留的是尾部（离 to 最近的 limit 根），不是头部', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 200, body: bodyOf(10, NOW) }));
    const page = await facet.fetch(query({}, { limit: 2 }), port);
    expect(page.bars.map((bar) => bar.eventTime)).toEqual([NOW - 60_000, NOW]);
  });

  it('同一时刻重复时留最后一条', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const body = bodyFrom([
      { t: NOW - 120_000, close: 1 },
      { t: NOW - 60_000, close: 2 },
      { t: NOW - 60_000, close: 3 },
    ]);
    const page = await facet.fetch(query({}, { limit: 10 }), fakePort(() => ({ status: 200, body })));
    expect(page.bars.map((bar) => bar.close)).toEqual([1, 3]);
  });

  it('窗口外的 bar 被裁掉', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const body = bodyFrom([
      { t: NOW - 600_000 },
      { t: NOW - 60_000 },
      { t: NOW + 60_000 },
    ]);
    const page = await facet.fetch(query({}, { from: NOW - 300_000, to: NOW, limit: 10 }), fakePort(() => ({ status: 200, body })));
    expect(page.bars.map((bar) => bar.eventTime)).toEqual([NOW - 60_000]);
  });

  it('窗口跨过保留期边界时，起点夹到 now - 保留期（不是 to - 保留期）', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 200, body: bodyOf(3, NOW - 6 * 86_400_000) }));
    // to 比 now 早 6 天：to - 7d 会落到保留期外，而 now - 7d 不会。
    await facet.fetch(query({}, { from: NOW - 30 * 86_400_000, to: NOW - 6 * 86_400_000, limit: 3 }), port);
    const url = new URL(port.calls[0]!.url);
    expect(Number(url.searchParams.get('period1'))).toBe(Math.floor((NOW - 7 * 86_400_000) / 1000));
  });

  it('请求带 interval 和与批量行情一致的 provider 标识', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 200, body: bodyOf(3, NOW) }));
    await facet.fetch(query({}, { limit: 3 }), port);
    const url = new URL(port.calls[0]!.url);
    expect(url.searchParams.get('interval')).toBe('1m');
    expect(port.calls[0]!.headers).toMatchObject({ 'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json' });
  });

  it('超出保留期的窗口不发请求、直接空页', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 200, body: bodyOf(3, NOW) }));
    const page = await facet.fetch(query({}, { from: NOW - 30 * 86_400_000, to: NOW - 20 * 86_400_000 }), port);
    expect(page.bars).toEqual([]);
    expect(port.calls).toHaveLength(0);
  });

  it('非本市场的符号是 not-covered', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 200, body: bodyOf(1, NOW) }));
    await expect(facet.fetch(query({ symbol: '600519.SS' }), port)).rejects.toMatchObject({ kind: 'not-covered' });
  });

  it('错误分类：429 限流、404 无覆盖', () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    expect(facet.classifyError!(new Error('HTTP 429'))).toBe('rate-limited');
    expect(facet.classifyError!(new YahooError('x', 'not-covered'))).toBe('not-covered');
    expect(facet.classifyError!(new Error('boom'))).toBeUndefined();
  });

  it('404 抛 YahooError not-covered', async () => {
    const facet = yahooHistoryFacet('us', { now: () => NOW });
    const port = fakePort(() => ({ status: 404, body: {} }));
    await expect(facet.fetch(query(), port)).rejects.toMatchObject({ kind: 'not-covered' });
  });
});

it('东半球按当地日期对齐月线并保留月柱，忽略追加的当日快照', async () => {
  const facet = yahooHistoryFacet('us', { now: () => NOW });
  const port = fakePort(() => {
    const t = [Date.parse('2026-09-30T14:00Z'), Date.parse('2026-10-31T13:00Z'), NOW];
    const prices = [12, 13, 14];
    return { status: 200, body: { chart: { result: [{
      meta: { exchangeTimezoneName: 'Australia/Sydney' }, timestamp: t.map((ms) => ms / 1000),
      indicators: { quote: [{ open: prices, high: prices, low: prices, close: prices }] },
    }] } } };
  });
  const page = await facet.fetch(query({ timeframe: '1M' }, { from: Date.UTC(2026, 9, 1) }), port);
  expect(new URL(port.calls[0]!.url).searchParams.get('interval')).toBe('1mo');
  expect(page.bars.map((bar) => [bar.eventTime, bar.close])).toEqual([
    [Date.UTC(2026, 9, 1), 12], [Date.UTC(2026, 10, 1), 13],
  ]);
});

it('周线折到周一，美股仅在请求扩展盘中时段时开启盘前盘后', async () => {
  const facet = yahooHistoryFacet('us', { now: () => NOW });
  const port = fakePort(() => ({ status: 200, body: bodyOf(1, NOW) }));
  const weekly = await facet.fetch(query({ timeframe: '1w' }, { from: NOW - 7 * 86400000 }), port);
  expect(weekly.bars[0]?.eventTime).toBe(Date.UTC(2026, 10, 23));
  expect(new URL(port.calls[0]!.url).searchParams.get('interval')).toBe('1wk');
  await facet.fetch({ ...query(), session: 'extended' }, port);
  expect(new URL(port.calls[1]!.url).searchParams.get('includePrePost')).toBe('true');
});
