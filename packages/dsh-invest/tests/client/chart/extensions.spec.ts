import { describe, expect, it } from 'vitest';
import { watchlistTargetsOf } from '../../../src/client/chart/extensions.ts';

describe('watchlistTargetsOf', () => {
  it('只拆一次，四段 id 的 market/ticker 都保留', () => {
    expect(watchlistTargetsOf(['BINANCE:linear-usdt:BTC/USDT:USDT'])).toEqual([{
      instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT',
      provider: 'binance',
      ticker: 'BTC/USDT:USDT',
      market: 'linear-usdt',
    }]);
  });

  it('裸 ticker 与坏写法不造假', () => {
    expect(watchlistTargetsOf(['BTCUSDT'])).toEqual([]);
    expect(watchlistTargetsOf(['binance:'])).toEqual([]);
  });
});
