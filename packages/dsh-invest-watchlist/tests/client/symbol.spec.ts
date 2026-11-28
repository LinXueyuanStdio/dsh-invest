import { expect, it } from 'vitest';
import { chartSymbolOf } from '../../src/client/symbol.ts';

it('只大写 venue 段，ticker 原样保留', () => {
  expect(chartSymbolOf('eastmoney.sz.etf:510300')).toBe('EASTMONEY.SZ.ETF:510300');
  expect(chartSymbolOf('ccxt.bybit:BTC/USDT:USDT')).toBe('CCXT.BYBIT:BTC/USDT:USDT');
  expect(chartSymbolOf('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('BINANCE:linear-usdt:BTC/USDT:USDT');
});

it('没有 ticker 的身份不产出图 symbol', () => {
  expect(chartSymbolOf('')).toBeUndefined();
  expect(chartSymbolOf('binance:')).toBeUndefined();
  expect(chartSymbolOf('binance')).toBeUndefined();
});
