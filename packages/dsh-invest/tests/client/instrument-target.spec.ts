import { describe, expect, it } from 'vitest';
import { detailTargetOf, sameDetailTarget } from '../../src/client/instrument/target.ts';

describe('detailTargetOf', () => {
  it('只归一三个身份字段，不派生串', () => {
    expect(detailTargetOf({ venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt' }))
      .toEqual({ venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt' });
    expect(detailTargetOf({ venue: 'binance', ticker: 'BTCUSDT', market: '' }))
      .toEqual({ venue: 'binance', ticker: 'BTCUSDT' });
  });

  it('只有类别或家族的预测合约仍进入预测视图，保留显式市场键', () => {
    const target = { venue: 'events', ticker: 'X' };
    expect(detailTargetOf({ ...target, family: 'prediction' }).market).toBe('prediction');
    expect(detailTargetOf({ ...target, assetClass: 'prediction' }).market).toBe('prediction');
    expect(detailTargetOf({ ...target, assetClass: 'prediction', market: 'spot' }).market).toBe('spot');
  });

  it('没有 venue 时只留 ticker', () => {
    expect(detailTargetOf({ ticker: ' BK1325 ' })).toEqual({ ticker: 'BK1325' });
  });

  it('同一身份的不同写法比较不看页面键', () => {
    expect(sameDetailTarget({ venue: 'binance', ticker: 'BTCUSDT' }, { venue: 'binance', ticker: 'BTCUSDT', name: 'BTC' })).toBe(true);
    expect(sameDetailTarget({ venue: 'binance', ticker: 'BTCUSDT' }, { venue: 'binance', ticker: 'BTCUSDT', market: 'spot' })).toBe(false);
  });
});
