import { describe, expect, it } from 'vitest';
import type { OrderIntent } from 'dsh-invest';
import { intentTickerOf, intentVenueOf, venueOfInstrumentId } from '../src/host/intent-instrument.ts';

function intent(overrides: Partial<OrderIntent>): OrderIntent {
  return {
    clientOrderId: 'c1', executorSessionId: 'es1', accountId: 'a1', instrumentId: 'BTCUSDT',
    side: 'buy', type: 'market', qty: 1, referencePrice: 1, basis: 'sig',
    ...overrides,
  } as OrderIntent;
}

describe('intent-instrument', () => {
  it('结构化身份优先：venue 与 ticker 分开读', () => {
    const one = intent({ instrument: { venue: 'binance', ticker: 'BTCUSDT' } });
    expect(intentVenueOf(one)).toBe('binance');
    expect(intentTickerOf(one)).toBe('BTCUSDT');
  });

  it('市场键接回行情面写法', () => {
    const one = intent({ instrument: { venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' } });
    expect(intentTickerOf(one)).toBe('linear-usdt:BTCUSDT');
  });

  it('旧事件回退到拆 instrumentId', () => {
    const legacy = intent({ instrumentId: 'BINANCE:BTCUSDT' });
    expect(intentVenueOf(legacy)).toBe('binance');
    expect(intentTickerOf(legacy)).toBe('BINANCE:BTCUSDT');
    // ccxt 的结算段不是 venue。
    expect(venueOfInstrumentId('BTC/USD:BTC')).toBeUndefined();
    expect(venueOfInstrumentId('BINANCE:BTCUSDT')).toBe('binance');
  });
});
