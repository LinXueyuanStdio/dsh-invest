import { expect, it } from 'vitest';
import { bookQueryOf, depthLevelsOf } from '../../src/client/executor-depth.ts';

it('keeps the instrument as the market ticker and maps asks/bids', () => {
  /*
   * 回归：曾经在这里按「交易所写法」去掉斜杠，把 `ANT/USDT:USDT` 变成
   * `ANTUSDT:USDT`。provider 会把后者读成「venue=ANTUSDT、symbol=USDT」，
   * 首帧永远等不到，票据于是显示「暂无盘口」而同一标的的 K 线是通的。
   */
  expect(bookQueryOf('binance', 'ANT/USDT:USDT')).toEqual({ venue: 'binance', ticker: 'ANT/USDT:USDT' });
  expect(bookQueryOf('tencent', '600519')).toEqual({ venue: 'tencent', ticker: '600519' });
  expect(depthLevelsOf({ asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] })).toEqual([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
});

it('carries the market key prefix as family/contract', () => {
  expect(bookQueryOf('binance', 'linear-usdt:BTC/USDT:USDT')).toMatchObject({
    ticker: 'linear-usdt:BTC/USDT:USDT',
    family: 'perp',
    contract: { margin: 'linear', settle: 'USDT' },
  });
  expect(bookQueryOf('longbridge', 'stock:700.HK')).toMatchObject({ family: 'stock' });
});
