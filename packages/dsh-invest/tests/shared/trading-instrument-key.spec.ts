import { describe, expect, test } from 'vitest';
import { instrumentKeyOf } from '../../src/shared/trading/types.ts';

describe('instrumentKeyOf', () => {
  test('同一 ticker 不同市场不同键', () => {
    expect(instrumentKeyOf({ venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' }))
      .not.toBe(instrumentKeyOf({ venue: 'binance', market: 'spot', ticker: 'BTC/USDT:USDT' }));
  });

  test('venue、市场与分隔符参与规范键', () => {
    expect(instrumentKeyOf({ venue: 'BINANCE', ticker: 'BTC/USDT:USDT' }))
      .toBe('binance\u0000\u0000BTCUSDTUSDT');
    expect(instrumentKeyOf({ venue: 'coinbase', ticker: 'BTC-USD' }))
      .toBe('coinbase\u0000\u0000BTCUSD');
  });
});
