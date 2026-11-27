import { expect, it } from 'vitest';
import { kindOfExecutorId, marketSegmentOf } from '../../../src/host/trading/execution-kind.ts';

it('maps every provider market family without inventing a drop', () => {
  expect(kindOfExecutorId('paper:binance:spot')).toBe('spot');
  expect(kindOfExecutorId('paper:binance:linear-usdt')).toBe('perp');
  expect(kindOfExecutorId('paper:binance:inverse-btc')).toBe('perp');
  expect(kindOfExecutorId('paper:binance:linear-usdt:1d')).toBe('perp');
  expect(kindOfExecutorId('paper:ccxt.hyperliquid:linear-usdc')).toBe('perp');
  expect(kindOfExecutorId('paper:ccxt.polymarket:linear-pusd')).toBe('perp');
  expect(kindOfExecutorId('paper:ccxt.polymarket:prediction')).toBe('prediction');
  expect(kindOfExecutorId('paper:tencent:stock:1d')).toBe('stock');
  expect(kindOfExecutorId('paper:fmp:us-stock:1d')).toBe('stock');
  expect(kindOfExecutorId('paper:sse:etf')).toBe('etf');
  expect(kindOfExecutorId('paper:infoway.fx:fx')).toBe('fx');
  expect(kindOfExecutorId('live:longbridge:stock')).toBe('hk');
  expect(kindOfExecutorId('paper:huatai:stock')).toBe('ashare');
});

it('keeps the real market segment for 1d executors', () => {
  expect(marketSegmentOf('paper:tencent:stock:1d')).toBe('stock');
  expect(marketSegmentOf('paper:binance:linear-usdt')).toBe('linear-usdt');
});
