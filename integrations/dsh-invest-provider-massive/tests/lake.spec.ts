import { expect, it } from 'vitest';
import { massiveManifests } from '../src/shared/manifest.ts';
import { envAuth, NOW, portOf } from './helpers.ts';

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
