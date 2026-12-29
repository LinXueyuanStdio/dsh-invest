import { expect, test } from 'vitest';
import { scriptMarket } from '../../src/host/script-market.ts';
import type { FeedQuery } from '../../src/host/feed/index.ts';

test('Pine tickerid 往返保留市场和上游结算段', async () => {
  const queries: FeedQuery[] = [];
  const market = await scriptMarket({ venue: 'ccxt.demo', market: 'spot', ticker: 'BTC/USDT', timeframe: '1d' }, {
    async symbolInfo(_venue, ticker) { return { ticker, mintick: ticker === 'BTC/USD:BTC' ? 2.5 : NaN }; },
    async symbols() { return { asOf: 0, symbols: [] }; },
    async bars(query) { queries.push(query); return { asOf: 0, bars: [] }; },
  });
  expect(market.symbol).toBe('ccxt.demo:spot:BTC/USDT');
  for (const id of [market.symbol, 'ccxt.demo:linear-usdt:BTC/USDT:USDT', 'ccxt.demo:inverse-btc:BTC/USD:BTC']) {
    expect(await market.symbolInfoOf!(id)).toMatchObject({ tickerid: id });
    await market.fetchSeries!(id, '1d', { limit: 2 });
  }
  expect(market.symbolInfo).not.toHaveProperty('mintick');
  expect(await market.symbolInfoOf!('ccxt.demo:inverse-btc:BTC/USD:BTC')).toMatchObject({
    mintick: 2.5, pricescale: 10, minmove: 25, basecurrency: 'BTC', currency: 'USD',
  });
  expect(queries).toMatchObject([
    { venue: 'ccxt.demo', market: 'spot', ticker: 'BTC/USDT' },
    { venue: 'ccxt.demo', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' },
    { venue: 'ccxt.demo', market: 'inverse-btc', ticker: 'BTC/USD:BTC' },
  ]);
});

test('跨标的读取包含 PineTS 预热窗口，保留脚本显式指定的根数', async () => {
  const queries: FeedQuery[] = [];
  const market = await scriptMarket({ venue: 'a', market: 'spot', ticker: 'ABC', timeframe: '60' }, {
    async symbols() { return { asOf: 0, symbols: [] }; },
    async bars(query) {
      queries.push(query);
      return { asOf: 0, bars: [] };
    },
  });
  const from = Date.UTC(2026, 0, 1);
  const to = from + (30 * 24 + 500) * 3_600_000;
  await market.fetchSeries!('b:spot:XYZ', '240', { from, to });
  await market.fetchSeries!('b:spot:XYZ', '240', { to, limit: 80 });
  expect(queries).toMatchObject([
    { venue: 'b', market: 'spot', ticker: 'XYZ', timeframe: '240', from, to, limit: 306 },
    { venue: 'b', market: 'spot', ticker: 'XYZ', timeframe: '240', to, limit: 80 },
  ]);
});
