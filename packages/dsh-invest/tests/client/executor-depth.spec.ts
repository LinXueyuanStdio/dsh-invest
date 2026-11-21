import { expect, it, vi } from 'vitest';
import { depthTickerOf, loadDepthLevels } from '../../src/client/executor-depth.ts';

it('normalizes the catalog ticker and maps asks/bids', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({
    ok: true,
    data: { asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] },
  }), { status: 200 }));
  const levels = await loadDepthLevels(fetch, 'binance', 'ETH/BTC');
  expect(depthTickerOf('ETH/BTC')).toBe('ETHBTC');
  expect(levels).toEqual([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
  expect(fetch).toHaveBeenCalledWith('/dsh-invest/detail/binance/ETHBTC/depth', expect.anything());
});

it('folds HTTP/not-covered failures into the real empty state', async () => {
  expect(await loadDepthLevels(async () => new Response('{}', { status: 404 }), 'binance', 'BTCUSDT')).toEqual([]);
  expect(await loadDepthLevels(async () => { throw new Error('down'); }, 'binance', 'BTCUSDT')).toEqual([]);
});
