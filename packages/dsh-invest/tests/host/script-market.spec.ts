import { expect, test } from 'vitest';
import { scriptMarket } from '../../src/host/script-market.ts';
import type { FeedQuery } from '../../src/host/feed/index.ts';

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
