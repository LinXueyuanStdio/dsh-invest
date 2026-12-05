import { describe, expect, test } from 'vitest';
import { instrumentKeyOf } from '../../src/shared/trading/types.ts';

describe('instrumentKeyOf', () => {
  test('四段 id 的市场段不进比较键', () => {
    // 按第一个冒号切会把 `linear-usdt:` 算进键里，同一只票对不上持仓。
    expect(instrumentKeyOf('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('BTCUSDTUSDT');
    expect(instrumentKeyOf('BTC/USDT:USDT')).toBe('BTCUSDTUSDT');
  });

  test('venue 与分隔符都不参与比较', () => {
    expect(instrumentKeyOf('binance:BTCUSDT')).toBe('BTCUSDT');
    expect(instrumentKeyOf('coinbase:BTC-USD')).toBe('BTCUSD');
    expect(instrumentKeyOf('BTCUSDT')).toBe('BTCUSDT');
  });

  test('市场键带前缀时只取 ticker', () => {
    expect(instrumentKeyOf('tencent:stock:000002')).toBe('000002');
    expect(instrumentKeyOf('TENCENT:etf:510050')).toBe('510050');
  });
});
