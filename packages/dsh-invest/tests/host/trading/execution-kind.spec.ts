import { expect, it } from 'vitest';
import { kindOfExecutor } from '../../../src/host/trading/execution-kind.ts';

it('maps every provider market family without inventing a drop', () => {
  expect(kindOfExecutor({ venue: 'binance', marketType: 'spot' })).toBe('spot');
  expect(kindOfExecutor({ venue: 'binance', marketType: 'linear-usdt' })).toBe('perp');
  expect(kindOfExecutor({ venue: 'binance', marketType: 'inverse-btc' })).toBe('perp');
  expect(kindOfExecutor({ venue: 'binance', marketType: 'linear-usdt:1d' })).toBe('perp');
  expect(kindOfExecutor({ venue: 'ccxt.hyperliquid', marketType: 'linear-usdc' })).toBe('perp');
  expect(kindOfExecutor({ venue: 'ccxt.polymarket', marketType: 'linear-pusd' })).toBe('perp');
  expect(kindOfExecutor({ venue: 'ccxt.polymarket', marketType: 'prediction' })).toBe('prediction');
  expect(kindOfExecutor({ venue: 'tencent', marketType: 'stock:1d' })).toBe('stock');
  expect(kindOfExecutor({ venue: 'fmp', marketType: 'us-stock:1d' })).toBe('stock');
  expect(kindOfExecutor({ venue: 'sse', marketType: 'etf' })).toBe('etf');
  expect(kindOfExecutor({ venue: 'infoway.fx', marketType: 'fx' })).toBe('fx');
  expect(kindOfExecutor({ venue: 'longbridge', marketType: 'stock' })).toBe('hk');
  expect(kindOfExecutor({ venue: 'huatai', marketType: 'stock' })).toBe('ashare');
});
