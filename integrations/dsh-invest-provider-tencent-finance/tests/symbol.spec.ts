/**
 * A 股代码归一化:哪一位决定交易所,以及为什么 `000001` 不是上证指数。
 * @module tests/symbol
 */

import { describe, expect, it } from 'vitest';
import { tencentSymbolOf } from '../src/host/symbol.ts';

describe('tencentSymbolOf', () => {
  it.each([
    ['600519', 'sh600519'],
    ['SH600519', 'sh600519'],
    ['sh600519', 'sh600519'],
    ['000001', 'sz000001'],
    ['300750', 'sz300750'],
    ['002594', 'sz002594'],
    ['430047', 'bj430047'],
    ['830799', 'bj830799'],
    ['900901', 'sh900901'],
  ])('%s → %s', (raw, expected) => {
    expect(tencentSymbolOf(raw)).toBe(expected);
  });

  it('显式前缀优先:sh000001 是上证指数,不是平安银行', () => {
    expect(tencentSymbolOf('sh000001')).toBe('sh000001');
    expect(tencentSymbolOf('000001')).toBe('sz000001');
  });

  it('去掉空白', () => {
    expect(tencentSymbolOf('  SH600519 ')).toBe('sh600519');
  });

  it.each(['', '   ', 'BTCUSDT', '60051', '6005199', 'sz600519x', 'sh60051', '12345678', '123456', '234567'])(
    '不是 A 股代码:%s',
    (raw) => {
      expect(tencentSymbolOf(raw)).toBeUndefined();
    },
  );
});
