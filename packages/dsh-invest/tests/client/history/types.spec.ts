import { describe, expect, it } from 'vitest';
import { historyKeyOf, normalizeIdentity } from '../../../src/client/history/types.ts';

describe('history identity key', () => {
  it('market 进入键，同一 venue/ticker 的现货与永续不共用', () => {
    const spot = historyKeyOf({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1m' });
    const perp = historyKeyOf({ venue: 'binance', market: 'linear-usdt', ticker: 'BTCUSDT', timeframe: '1m' });
    expect(spot).toBe('binance|BTCUSDT|1m');
    expect(perp).toBe('binance|linear-usdt|BTCUSDT|1m');
    expect(perp).not.toBe(spot);
  });

  it('空 market 与缺省同键', () => {
    expect(historyKeyOf({ venue: 'binance', market: '  ', ticker: 'BTCUSDT', timeframe: '1m' }))
      .toBe('binance|BTCUSDT|1m');
    expect(normalizeIdentity({ venue: ' BINANCE ', market: ' ', ticker: 'BTCUSDT', timeframe: '1m' }))
      .toEqual({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1m' });
  });
});
