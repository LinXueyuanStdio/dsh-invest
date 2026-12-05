import { describe, expect, test } from 'vitest';
import { quoteRowOf } from '../../src/shared/invest/quote.ts';

describe('quoteRowOf', () => {
  test('只有 id 时拆一次，四段 id 的市场段不留在 ticker 里', () => {
    expect(quoteRowOf({ id: 'binance:linear-usdt:BTCUSDT' }))
      .toEqual({ id: 'binance:linear-usdt:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' });
  });

  test('unified symbol 自带的结算段原样保留', () => {
    // `BTC/USDT:USDT` 的第二个冒号是结算币，不是市场段：不能被当成 `USDT` 市场。
    expect(quoteRowOf({ id: 'binance:BTC/USDT:USDT' }))
      .toEqual({ id: 'binance:BTC/USDT:USDT', venue: 'binance', ticker: 'BTC/USDT:USDT' });
  });

  test('显式 venue + 裸 ticker 直接用整串当 ticker', () => {
    expect(quoteRowOf({ id: 'BTC/USDT', venue: 'binance' }))
      .toEqual({ id: 'BTC/USDT', venue: 'binance', ticker: 'BTC/USDT' });
  });

  test('结构化字段齐了就不再解析 id', () => {
    expect(quoteRowOf({ id: 'x', venue: 'binance', ticker: 'ETHUSDT', market: 'spot' }))
      .toEqual({ id: 'x', venue: 'binance', ticker: 'ETHUSDT', market: 'spot' });
  });

  test('拆不出场所的裸 id 返回 undefined', () => {
    expect(quoteRowOf({ id: 'BTC/USDT' })).toBeUndefined();
    expect(quoteRowOf({ id: '  ' })).toBeUndefined();
  });
});
