import { describe, expect, it } from 'vitest';
import { yahooAccepts, yahooSymbolOf } from '../src/host/symbol.ts';

describe('yahooSymbolOf', () => {
  it('美股：剥前缀与 .US 后缀', () => {
    expect(yahooSymbolOf('us', 'AAPL')).toBe('AAPL');
    expect(yahooSymbolOf('us', 'YAHOO:AAPL')).toBe('AAPL');
    expect(yahooSymbolOf('us', 'AAPL.US')).toBe('AAPL');
    expect(yahooSymbolOf('us', 'BRK.B')).toBe('BRK.B');
  });

  it('美股：小写归一成大写（无歧义，用户怎么敲都行）', () => {
    expect(yahooSymbolOf('us', 'aapl')).toBe('AAPL');
  });

  it('港股：hk00700 补成 4 位再拼 .HK', () => {
    expect(yahooSymbolOf('hk', 'hk00700')).toBe('0700.HK');
    expect(yahooSymbolOf('hk', '0700.HK')).toBe('0700.HK');
    expect(yahooSymbolOf('hk', '00700.HK')).toBe('0700.HK');
  });

  it('港股：裸数字不猜交易所', () => {
    expect(yahooSymbolOf('hk', '0700')).toBeUndefined();
  });

  it('A 股：sh/sz 映射到 .SS/.SZ', () => {
    expect(yahooSymbolOf('cn', 'sh600519')).toBe('600519.SS');
    expect(yahooSymbolOf('cn', '600519.SS')).toBe('600519.SS');
    expect(yahooSymbolOf('cn', 'sz000001')).toBe('000001.SZ');
  });

  it('A 股：裸六位与北交所不认', () => {
    expect(yahooSymbolOf('cn', '600519')).toBeUndefined();
    expect(yahooSymbolOf('cn', 'bj920982')).toBeUndefined();
  });
});

describe('yahooAccepts', () => {
  it('按市场只认归一化后的写法', () => {
    expect(yahooAccepts('us')('AAPL')).toBe(true);
    expect(yahooAccepts('hk')('0700.HK')).toBe(true);
    expect(yahooAccepts('cn')('600519.SS')).toBe(true);
    expect(yahooAccepts('cn')('AAPL')).toBe(false);
    expect(yahooAccepts('hk')('0700')).toBe(false);
  });
});
