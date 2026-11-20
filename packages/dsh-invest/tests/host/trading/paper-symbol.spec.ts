import { describe, expect, it } from 'vitest';
import { paperLakeSymbolOf } from '../../../src/host/trading/paper-symbol.ts';

describe('paperLakeSymbolOf', () => {
  it('去掉 venue 段与分隔符，转大写', () => {
    expect(paperLakeSymbolOf('BINANCE:BTCUSDT')).toBe('BTCUSDT');
    expect(paperLakeSymbolOf('CCXT.COINBASE:BTC/USDT')).toBe('BTCUSDT');
    expect(paperLakeSymbolOf('BTC/USDT')).toBe('BTCUSDT');
    expect(paperLakeSymbolOf('510050')).toBe('510050');
  });

  it('反过来永续的湖符号保留下划线', () => {
    // 湖里的序列键就是 `BTCUSD_PERP`；删掉下划线会变成另一个 symbol。
    expect(paperLakeSymbolOf('BTCUSD_PERP')).toBe('BTCUSD_PERP');
    expect(paperLakeSymbolOf('BTCUSD_250328')).toBe('BTCUSD_250328');
    expect(paperLakeSymbolOf('BTCUSD_PERP ')).toBe('BTCUSD_PERP');
  });

  it('空串返回空串', () => {
    expect(paperLakeSymbolOf('')).toBe('');
    expect(paperLakeSymbolOf('   ')).toBe('');
  });
});
