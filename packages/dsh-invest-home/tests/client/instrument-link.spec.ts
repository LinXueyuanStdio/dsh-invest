/**
 * 热榜行 → 标的详情的身份映射。
 */

import { describe, expect, it } from 'vitest';
import { aShareInstrumentOf, cryptoInstrumentOf } from '../../src/client/instrument-link.ts';

describe('aShareInstrumentOf', () => {
  it('人气榜优先采用交易所，旧快照缺字段时只识别已知 A 股号段', () => {
    expect(aShareInstrumentOf('600519', 'sh')).toEqual({ venue: 'tencent', ticker: 'sh600519' });
    expect(aShareInstrumentOf('000001', 'sz')).toEqual({ venue: 'tencent', ticker: 'sz000001' });
    expect(aShareInstrumentOf('920001', 'bj')).toEqual({ venue: 'tencent', ticker: 'bj920001' });
    expect(aShareInstrumentOf('601360')).toEqual({ venue: 'tencent', ticker: 'sh601360' });
    expect(aShareInstrumentOf('000938')).toEqual({ venue: 'tencent', ticker: 'sz000938' });
    expect(aShareInstrumentOf('920001')).toEqual({ venue: 'tencent', ticker: 'bj920001' });
    expect(aShareInstrumentOf('999999')).toBeUndefined();
  });

  it('不是 6 位代码时不猜', () => {
    expect(aShareInstrumentOf('60051')).toBeUndefined();
    expect(aShareInstrumentOf('AAPL')).toBeUndefined();
    expect(aShareInstrumentOf('')).toBeUndefined();
  });
});

describe('cryptoInstrumentOf', () => {
  it('币种符号 → 裸符号，交易对由目录解析', () => {
    expect(cryptoInstrumentOf('btc')).toEqual({ ticker: 'BTC' });
    expect(cryptoInstrumentOf(' eth ')).toEqual({ ticker: 'ETH' });
  });

  it('计价币与非法符号不拼', () => {
    expect(cryptoInstrumentOf('usdt')).toBeUndefined();
    expect(cryptoInstrumentOf('usdc')).toBeUndefined();
    expect(cryptoInstrumentOf('a')).toBeUndefined();
    expect(cryptoInstrumentOf('btc/usdt')).toBeUndefined();
  });
});
