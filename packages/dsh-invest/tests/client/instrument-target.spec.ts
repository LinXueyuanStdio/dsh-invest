import { describe, expect, it } from 'vitest';
import { detailTargetOf, sameDetailTarget } from '../../src/client/instrument/target.ts';

describe('detailTargetOf', () => {
  it('页面键由 venue + market + ticker 派生', () => {
    expect(detailTargetOf({ venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt' }))
      .toEqual({ instrumentId: 'binance:linear-usdt:BTC/USDT', venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt' });
    expect(detailTargetOf({ venue: 'binance', ticker: 'BTCUSDT', market: '' }))
      .toEqual({ instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: '' });
  });

  it('没有 venue 时页面键就是 ticker', () => {
    expect(detailTargetOf({ ticker: ' BK1325 ' })).toEqual({ instrumentId: 'BK1325', ticker: 'BK1325' });
  });

  it('同一身份的不同写法比较不看页面键', () => {
    expect(sameDetailTarget({ venue: 'binance', ticker: 'BTCUSDT' }, { venue: 'binance', ticker: 'BTCUSDT', name: 'BTC' })).toBe(true);
    expect(sameDetailTarget({ venue: 'binance', ticker: 'BTCUSDT' }, { venue: 'binance', ticker: 'BTCUSDT', market: 'spot' })).toBe(false);
  });
});
