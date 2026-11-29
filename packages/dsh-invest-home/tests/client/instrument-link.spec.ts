/**
 * 热榜行 → 标的详情的身份映射。
 */

import { describe, expect, it } from 'vitest';
import { aShareInstrumentOf, cryptoInstrumentOf } from '../../src/client/instrument-link.ts';

describe('aShareInstrumentOf', () => {
  it('上游 market 优先,缺省按代码段推', () => {
    expect(aShareInstrumentOf('600519', 'sh')).toBe('tencent:sh600519');
    expect(aShareInstrumentOf('000001', 'sz')).toBe('tencent:sz000001');
    expect(aShareInstrumentOf('600519')).toBe('tencent:sh600519');
    expect(aShareInstrumentOf('000001')).toBe('tencent:sz000001');
    expect(aShareInstrumentOf('920001')).toBe('tencent:bj920001');
    expect(aShareInstrumentOf('830001')).toBe('tencent:bj830001');
  });

  it('不是 6 位代码时不猜', () => {
    expect(aShareInstrumentOf('60051')).toBeUndefined();
    expect(aShareInstrumentOf('AAPL')).toBeUndefined();
    expect(aShareInstrumentOf('')).toBeUndefined();
  });
});

describe('cryptoInstrumentOf', () => {
  it('币种符号 → Binance USDT 现货对', () => {
    expect(cryptoInstrumentOf('btc')).toBe('binance:BTCUSDT');
    expect(cryptoInstrumentOf(' eth ')).toBe('binance:ETHUSDT');
  });

  it('计价币与非法符号不拼', () => {
    expect(cryptoInstrumentOf('usdt')).toBeUndefined();
    expect(cryptoInstrumentOf('usdc')).toBeUndefined();
    expect(cryptoInstrumentOf('a')).toBeUndefined();
    expect(cryptoInstrumentOf('btc/usdt')).toBeUndefined();
  });
});
