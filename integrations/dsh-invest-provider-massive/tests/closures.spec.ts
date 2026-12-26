import { expect, it } from 'vitest';
import { massiveManifests } from '../src/shared/manifest.ts';
import { envAuth, portOf } from './helpers.ts';

const NOW = Date.UTC(2026, 11, 28);
const MIN = 60_000;
const ticker = 'GCG7';
const product = { product_code: 'GC', trading_venue: 'XCEC' };

function event(day: string, time: string, kind: string) {
  return { ...product, session_end_date: '2026-' + day, timestamp: '2026-' + time + ':00Z', event: kind };
}

function fixture(venue: 'massive.futures' | 'massive.fx', respond: Parameters<typeof portOf>[0]) {
  const fake = portOf(respond);
  const lake = massiveManifests({ auth: envAuth('test'), now: () => NOW }).find((v) => v.id === venue)!.facets.lake!;
  const driver = lake.create(fake.port);
  if (!('bars' in driver)) throw new Error('expected a single driver');
  const fetch = (from: string, to: string, tf: '1m' | '1h' | '1d' = '1m',
    symbol = venue === 'massive.fx' ? 'C:EURUSD' : ticker) => driver.bars.fetchBars({
    venue, marketType: lake.map!.marketType, symbol: lake.map!.ticker!(symbol),
    kind: 'trade', tf, from: Date.parse(from), to: Date.parse(to), limit: 100,
  });
  return { fetch, calls: fake.calls };
}

const contract = { status: 200, body: { results: [{ ticker, ...product }] } };
const empty = { status: 200, body: { status: 'OK', resultsCount: 0 } };

it('期货按产品合并重复的分页面，跳过维护、节日和提前休市，保留跨日结算', async () => {
  const { fetch, calls } = fixture('massive.futures', ({ url }) => {
    if (url.includes('/contracts')) return contract;
    if (url.includes('/schedules')) {
      const next = url.includes('cursor=');
      return { status: 200, body: { status: 'OK',
        ...(!next ? { next_url: 'https://invalid.test/path?cursor=two&apiKey=bad' } : {}),
        results: next ? [
          event('11-27', '11-25T23:00', 'open'),
          event('11-27', '11-26T19:30', 'pre_open'),
          event('11-27', '11-26T23:00', 'open'),
          event('11-27', '11-27T19:45', 'close'),
          event('11-30', '11-29T23:00', 'open'),
        ] : [
          event('11-25', '11-25T22:00', 'close'),
          event('11-25', '11-24T23:00', 'open'),
          event('11-27', '11-25T23:00', 'open'),
        ],
      } };
    }
    return { status: 200, body: { results: [{
      window_start: Date.parse('2026-11-25') * 1e6, session_end_date: '2026-11-27',
      open: 1, high: 2, low: 1, close: 2,
    }] } };
  });
  for (const [from, to, tf] of [
    ['2026-11-25T22:00Z', '2026-11-25T22:59Z', '1m'],
    ['2026-11-26T19:30Z', '2026-11-26T22:59Z', '1m'],
    ['2026-11-26', '2026-11-26', '1d'],
    ['2026-11-27T19:45Z', '2026-11-27T21:59Z', '1m'],
  ] as const) {
    expect(await fetch(from, to, tf)).toEqual({
      records: [], verifiedEmptyRanges: [{ from: Date.parse(from), to: Date.parse(to) }],
    });
  }
  expect(calls).toHaveLength(3);
  expect(calls[1]!.url).toContain('product_code=GC&trading_venue=XCEC');
  expect(calls[2]!.url).toBe('https://api.massive.com/futures/v1/schedules?cursor=two');
  const page = await fetch('2026-11-27', '2026-11-27', '1d');
  expect(page.records[0]!.eventTime).toBe(Date.parse('2026-11-27'));
  expect(calls[3]!.url).toContain('window_start.gte=' + Date.parse('2026-11-25') + '000000');
});

it('暂停只核销整根，半点复市所在小时仍需取数', async () => {
  const { fetch, calls } = fixture('massive.futures', ({ url }) => {
    if (url.includes('/contracts')) return contract;
    if (url.includes('/schedules')) return { status: 200, body: { status: 'OK', results: [
      event('11-23', '11-23T13:45', 'pause'), event('11-23', '11-23T14:30', 'open'),
    ] } };
    return empty;
  });
  expect((await fetch('2026-11-23T13:45Z', '2026-11-23T14:29Z')).verifiedEmptyRanges).toHaveLength(1);
  expect(await fetch('2026-11-23T13:00Z', '2026-11-23T14:00Z', '1h')).toEqual({ records: [] });
  expect(calls).toHaveLength(3);
});

it.each([
  { status: 403, body: {} },
  { status: 200, body: { status: 'OK', results: [] } },
  { status: 200, body: { status: 'OK', results: [event('11-25', '11-25T22:00', 'close')] } },
  { status: 200, body: { status: 'OK', results: [
    event('11-25', '11-25T22:00', 'close'), event('11-26', '11-25T23:00', 'open'),
  ], next_url: 'https://invalid.test/bad' } },
])('日历不可用或不完整时不核销普通空页 %#', async (schedule) => {
  const { fetch, calls } = fixture('massive.futures', ({ url }) =>
    url.includes('/contracts') ? contract : url.includes('/schedules') ? schedule : empty);
  expect(await fetch('2026-11-25T22:00Z', '2026-11-25T22:59Z')).toEqual({ records: [] });
  expect(calls.at(-1)!.url).toContain('/aggs/');
});

it.each([
  ['2026-03-06T22:00Z', '2026-03-08T21:00Z'],
  ['2026-10-30T21:00Z', '2026-11-01T22:00Z'],
])('外汇按纽约钟点分别计算换季周末 %s 到 %s', async (start, end) => {
  const { fetch, calls } = fixture('massive.fx', () => empty);
  const to = Date.parse(end) - MIN;
  expect(await fetch(start, new Date(to).toISOString())).toEqual({
    records: [], verifiedEmptyRanges: [{ from: Date.parse(start), to }],
  });
  expect(calls).toHaveLength(0);
  expect(await fetch(end, end)).toEqual({ records: [] });
  expect(calls).toHaveLength(1);
});

it('金银的每日停报不影响普通货币对和 UTC 日线', async () => {
  const { fetch, calls } = fixture('massive.fx', () => empty);
  for (const symbol of ['C:XAUUSD', 'C:XAGUSD']) {
    expect((await fetch('2026-07-07T21:00Z', '2026-07-07T21:59Z', '1m', symbol)).verifiedEmptyRanges).toHaveLength(1);
  }
  expect(calls).toHaveLength(0);
  expect(await fetch('2026-07-07T21:00Z', '2026-07-07T21:59Z')).toEqual({ records: [] });
  expect(await fetch('2026-07-07', '2026-07-07', '1d', 'C:XAUUSD')).toEqual({ records: [] });
});

it('圣诞前后有报价的小时照常落盘，元旦完整空响应可以核销', async () => {
  const start = Date.parse('2026-12-24T22:00Z');
  const end = Date.parse('2026-12-25T21:00Z');
  const { fetch } = fixture('massive.fx', ({ url }) => url.includes('2026-01-01') ? empty : {
    status: 200, body: { status: 'OK', resultsCount: 2, results: [start, end].map((t) => ({ t, o: 1, h: 2, l: 1, c: 2 })) },
  });
  const page = await fetch('2026-12-24T22:00Z', '2026-12-25T21:00Z', '1h');
  expect(page.records.map((r) => r.eventTime)).toEqual([start, end]);
  expect(page.verifiedEmptyRanges).toEqual([{ from: start + 60 * MIN, to: end - 1 }]);
  expect((await fetch('2026-01-01', '2026-01-01', '1d')).verifiedEmptyRanges).toHaveLength(1);
});

it.each([{}, { status: 'OK', resultsCount: 0, next_url: 'more' }, { status: 'OK', resultsCount: 1, results: [{}] }])(
  '外汇假期截断或坏响应继续保留缺口 %#', async (body) => {
    const { fetch } = fixture('massive.fx', () => ({ status: 200, body }));
    expect(await fetch('2026-12-25T01:00Z', '2026-12-25T05:00Z')).toEqual({ records: [] });
  },
);
