import { expect, it } from 'vitest';
import { detailIdentityOf } from '../../src/client/detail-model.ts';

it('target 带结构化字段时不再拆 instrumentId', () => {
  expect(detailIdentityOf({
    instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT',
    venue: 'binance',
    ticker: 'BTC/USDT:USDT',
  })).toEqual({ venue: 'binance', ticker: 'BTC/USDT:USDT' });
});

it('只有 instrumentId 时按规范解析器兜底，不把市场段算进 ticker', () => {
  expect(detailIdentityOf({ instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT' }))
    .toEqual({ venue: 'binance', ticker: 'BTC/USDT:USDT' });
  expect(detailIdentityOf({ instrumentId: 'tencent:600519' })).toEqual({ venue: 'tencent', ticker: '600519' });
});
