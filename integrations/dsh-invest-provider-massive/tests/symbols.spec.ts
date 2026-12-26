import { describe, expect, it } from 'vitest';
import {
  massiveCryptoSymbolOf,
  massiveFuturesSymbolOf,
  massiveFxSymbolOf,
  massiveIndexSymbolOf,
  massiveStockSymbolOf,
} from '../src/host/symbols.ts';

describe('symbols', () => {
  it('股票代码大写化并接受点 / 连字符', () => {
    expect(massiveStockSymbolOf(' aapl ')).toBe('AAPL');
    expect(massiveStockSymbolOf('brk.b')).toBe('BRK.B');
    expect(massiveStockSymbolOf('I:SPX')).toBeUndefined();
    expect(massiveStockSymbolOf('')).toBeUndefined();
  });

  it('指数 / 外汇 / 加密保留上游前缀', () => {
    expect(massiveIndexSymbolOf('i:ndx')).toBe('I:NDX');
    expect(massiveIndexSymbolOf('AAPL')).toBeUndefined();
    expect(massiveFxSymbolOf('c:eurusd')).toBe('C:EURUSD');
    expect(massiveFxSymbolOf('C:EURUSDX')).toBeUndefined();
    expect(massiveCryptoSymbolOf('x:btcusd')).toBe('X:BTCUSD');
    expect(massiveCryptoSymbolOf('BTCUSD')).toBeUndefined();
  });

  it('期货合约', () => {
    expect(massiveFuturesSymbolOf('gcz6')).toBe('GCZ6');
    expect(massiveFuturesSymbolOf('0AF002')).toBe('0AF002');
    expect(massiveFuturesSymbolOf('GC Z6')).toBeUndefined();
  });
});
