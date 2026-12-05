import { expect, it } from 'vitest';
import { detailIdentityOf } from '../../src/client/detail-model.ts';

it('target 带结构化字段时不再拆 instrumentId', () => {
  expect(detailIdentityOf({
    instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT',
    venue: 'binance',
    ticker: 'BTC/USDT:USDT',
  })).toEqual({ venue: 'binance', ticker: 'BTC/USDT:USDT' });
});
