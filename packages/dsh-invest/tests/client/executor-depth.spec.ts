import { expect, it } from 'vitest';
import { depthLevelsOf, depthTickerOf } from '../../src/client/executor-depth.ts';

it('normalizes the catalog ticker and maps asks/bids', () => {
  expect(depthTickerOf('ETH/BTC')).toBe('ETHBTC');
  expect(depthLevelsOf({ asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] })).toEqual([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
});
