import { expect, it } from 'vitest';
import { chartSymbolOf } from '../../src/client/symbol.ts';

it('原样透传，不再拆 venue/ticker', () => {
  expect(chartSymbolOf('eastmoney.sz.etf:510300')).toBe('eastmoney.sz.etf:510300');
  expect(chartSymbolOf('ccxt.bybit:BTC/USDT:USDT')).toBe('ccxt.bybit:BTC/USDT:USDT');
  expect(chartSymbolOf('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('BINANCE:linear-usdt:BTC/USDT:USDT');
});

it('空串不产出；其余原样交给图表（不再判断段数）', () => {
  expect(chartSymbolOf('')).toBeUndefined();
  expect(chartSymbolOf('  ')).toBeUndefined();
  expect(chartSymbolOf('binance:')).toBe('binance:');
  expect(chartSymbolOf('binance')).toBe('binance');
});
