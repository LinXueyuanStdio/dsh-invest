import { expect, it, vi } from 'vitest';
import { depthTickerOf, loadDepthLevels, subscribeDepthLevels } from '../../src/client/executor-depth.ts';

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

it('subscribes depth through the shared detail stream and maps snapshots', () => {
  const off = vi.fn();
  let listener: ((response: any) => void) | undefined;
  const subscribe = vi.fn((_query: unknown, onSnapshot: (response: any) => void) => {
    listener = onSnapshot;
    return off;
  });
  const stream = { subscribe } as unknown as import('../../src/client/detail-stream.ts').DetailStream;
  const levels = vi.fn();
  const unsubscribe = subscribeDepthLevels(stream, 'binance', 'ETH/BTC', 'zh', levels);
  expect(subscribe).toHaveBeenCalledWith(
    { venue: 'binance', ticker: 'ETHBTC', section: 'depth', locale: 'zh' },
    expect.any(Function),
    expect.any(Function),
  );
  listener!({ ok: true, data: { asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] } });
  expect(levels).toHaveBeenCalledWith([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
  unsubscribe();
  expect(off).toHaveBeenCalledTimes(1);
});
