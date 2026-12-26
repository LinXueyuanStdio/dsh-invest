import { expect, it } from 'vitest';
import { massiveManifests } from '../src/shared/manifest.ts';
import { DAY, envAuth, NOW, portOf } from './helpers.ts';

it('加密湖名录与热读身份一致，升序回填已收盘的 bar 并前移游标', async () => {
  const lake = massiveManifests({ auth: envAuth('test'), now: () => NOW })
    .find((venue) => venue.id === 'massive.crypto')!.facets.lake!;
  const fake = portOf(({ url }) => ({
    status: 200,
    body: { results: url.includes('/reference/') ? [{ ticker: 'X:BTCUSD' }] :
      [NOW, NOW - 60_000, NOW - 120_000].map((t) => ({ t, o: 1, h: 2, l: 1, c: 2 })) },
  }));
  const drivers = lake.create(fake.port);
  if (!('bars' in drivers)) throw new Error('expected a single driver');
  const { bars } = drivers;
  const [entry] = await bars.listInstruments();
  const symbol = lake.map!.ticker!('X:BTCUSD');
  expect(entry).toMatchObject({ venue: 'massive.crypto', marketType: 'spot', symbol });
  expect(lake.map!.canonical!(symbol)).toBe('X:BTCUSD');
  const request = { venue: 'massive.crypto', symbol, kind: 'trade', marketType: 'spot', tf: '1m',
    from: NOW - 120_000, to: NOW, limit: 10 } as const;
  const page = await bars.fetchBars(request);
  expect(page.records.map((bar) => bar.eventTime)).toEqual([NOW - 120_000, NOW - 60_000]);
  expect(page.nextFrom).toBe(NOW);
  expect(fake.calls[1]!.url).toContain('X%3ABTCUSD/range/1/minute');
  expect(fake.calls[1]!.url).toContain('sort=asc');
  await expect(bars.fetchBars({ ...request, kind: 'markPrice' })).rejects.toThrow();
  expect(fake.calls).toHaveLength(2);
});

const today = Date.UTC(2026, 11, 1);
const option = 'O:SPY280121C00750000';

function setup(venue: string, fake: ReturnType<typeof portOf>, now = () => NOW, optionUnderlyings: string[] = []) {
  const lake = massiveManifests({ auth: envAuth('test'), now, optionUnderlyings })
    .find((entry) => entry.id === venue)!.facets.lake!;
  const driver = lake.create(fake.port);
  if (!('bars' in driver)) throw new Error('expected a single driver');
  return { lake, driver, bars: driver.bars };
}

it.each([
  ['massive', 'stock', 'AAPL'],
  ['massive.index', 'stock', 'I:NDX'],
  ['massive.fx', 'fx', 'C:EURUSD'],
  ['massive.options', 'stock', option],
  ['massive.futures', 'stock', 'GCG7'],
] as const)('%s 的目录、回填与热读共用身份，只声明可回填周期', async (venue, market, ticker) => {
  const fake = portOf(() => ({ status: 200, body: { results: [{ ticker, active: true, name: 'test' }] } }));
  const { lake, driver, bars } = setup(venue, fake, () => NOW, ['SPY']);
  expect(driver).toMatchObject({ timeframes: ['1m', '5m', '15m', '30m', '1h', '1d'] });
  const symbol = lake.map!.ticker!(ticker.toLowerCase());
  expect(symbol).toBe(encodeURIComponent(ticker));
  expect(lake.map!.canonical!(symbol)).toBe(ticker);
  expect(lake.map).toMatchObject({ venue, marketType: market });
  expect(await bars.listInstruments()).toMatchObject([{ venue, marketType: market, symbol }]);
  const request = { venue, marketType: market, symbol, kind: 'trade', tf: '1d', from: today, to: today, limit: 1 } as const;
  await expect(bars.fetchBars({ ...request, marketType: 'spot' })).rejects.toThrow();
  await expect(bars.fetchBars({ ...request, tf: '1w' })).rejects.toThrow();
  expect(fake.calls).toHaveLength(1);
});

it.each([
  ['massive', 'AAPL', today, 21],
  ['massive.index', 'I:NDX', Date.UTC(2026, 6, 7), 20],
  ['massive.options', option, today, 21],
] as const)('%s 按美东收市回填单日，v2 使用日期边界和未复权价格', async (venue, ticker, day, closeHour) => {
  let now = day + closeHour * 3_600_000 - 1;
  const fake = portOf(() => ({ status: 200, body: { results: [day - DAY, day, day + DAY].map((t) =>
    ({ t: t + 5 * 3_600_000, o: 1, h: 2, l: 1, c: 2 })) } }));
  const { lake, bars } = setup(venue, fake, () => now);
  if (venue === 'massive.options') expect(await bars.listInstruments()).toEqual([]);
  const request = { venue, marketType: 'stock', symbol: lake.map!.ticker!(ticker), kind: 'trade',
    tf: '1d', from: day, to: day, limit: 1 } as const;
  expect(await bars.fetchBars(request)).toEqual({ records: [] });
  expect(fake.calls).toHaveLength(0);
  now++;
  expect(await bars.fetchBars(request)).toMatchObject({ records: [{ eventTime: day }], nextFrom: day + DAY });
  const date = new Date(day).toISOString().slice(0, 10);
  const url = new URL(fake.calls[0]!.url);
  expect(url.pathname).toBe(`/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/1/day/${date}/${date}`);
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ adjusted: 'false', sort: 'asc', limit: '1' });
  expect(lake.caps.calendars!.stock!.hourlyAlignment).toBe('clock');
  expect(lake.caps.calendars!.stock!.holidays).toContain('2026-12-25');
});

it('外汇保留周日夜盘，等 UTC 换日才写日线', async () => {
  const sunday = today - 2 * DAY;
  const fake = portOf(() => ({ status: 200, body: { results: [{ t: sunday, o: 1, h: 2, l: 1, c: 2 }] } }));
  const { lake, bars } = setup('massive.fx', fake);
  const holidays = lake.caps.calendars!.fx!.holidays;
  expect(holidays).toContain('2026-11-28');
  expect(holidays).not.toContain('2026-11-29');
  const page = await bars.fetchBars({ venue: 'massive.fx', marketType: 'fx', symbol: 'C%3AEURUSD', kind: 'trade',
    tf: '1d', from: sunday, to: NOW, limit: 10 });
  expect(page.records.map((bar) => bar.eventTime)).toEqual([sunday]);
  expect(fake.calls[0]!.url).toContain('/2026-11-29/2026-11-30');
});

it('期货按前夜纳秒窗口升序取数，缺失结算日的响应不能落到错误的交易日', async () => {
  const row = { window_start: (today - 3_600_000) * 1e6, open: 1, high: 2, low: 1, close: 2 };
  const fake = portOf(() => ({ status: 200, body: { results: [row, { ...row, session_end_date: '2026-12-01' }] } }));
  let now = today + 22 * 3_600_000 - 1;
  const { bars } = setup('massive.futures', fake, () => now);
  const request = { venue: 'massive.futures', marketType: 'stock', symbol: 'GCG7', kind: 'trade',
    tf: '1d', from: today, to: today, limit: 1 } as const;
  expect(await bars.fetchBars(request)).toEqual({ records: [] });
  now++;
  expect(await bars.fetchBars(request)).toMatchObject({ records: [{ eventTime: today }], nextFrom: today + DAY });
  const params = new URL(fake.calls.find(({ url }) => url.includes('/futures/v1/aggs/'))!.url).searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    resolution: '1session', sort: 'window_start.asc', limit: '1',
    'window_start.gte': String(today - DAY) + '000000', 'window_start.lte': String(today - 1) + '000000',
  });
  const page = await bars.fetchBars({ ...request, from: today - DAY, limit: 2 });
  expect(page.records.map((bar) => bar.eventTime)).toEqual([today]);
});

it('5 分钟窗口起点落在半根时，补足基础分钟配额并沿实际末根前进', async () => {
  const step = 300_000;
  const fake = portOf(() => ({ status: 200, body: { results: [0, 1, 2].map((i) =>
    ({ t: today + i * step, o: 1, h: 2, l: 1, c: 2 })) } }));
  const { bars } = setup('massive', fake);
  const page = await bars.fetchBars({ venue: 'massive', marketType: 'stock', symbol: 'AAPL', kind: 'trade',
    tf: '5m', from: today + 1, to: NOW, limit: 1 });
  expect(page).toMatchObject({ records: [{ eventTime: today + step }], nextFrom: today + 2 * step });
  expect(new URL(fake.calls[0]!.url).searchParams.get('limit')).toBe('10');
});
