/**
 * 手动输入:把用户写的一行字折成 `venue:ticker`。
 *
 * 只做两件确定的事:`venue:ticker` 原样保留(venue 小写、ticker 大写),
 * 以及裸 A 股代码默认走 `tencent`。不做「猜一个不存在的交易所」——那会得到一行
 * 永远没有价格的标的。
 * @module tests/client/manual
 */

import { describe, expect, it } from 'vitest';
import { manualInstrumentOf } from '../../src/client/manual.ts';

describe('manualInstrumentOf', () => {
  it('venue:ticker 保留交易所,统一大小写', () => {
    expect(manualInstrumentOf('tencent:600519')).toBe('tencent:600519');
    expect(manualInstrumentOf('TENCENT:sh600519')).toBe('tencent:SH600519');
    expect(manualInstrumentOf('binance:btcusdt')).toBe('binance:BTCUSDT');
    expect(manualInstrumentOf('coinbase:eth-usd')).toBe('coinbase:ETH-USD');
  });

  it('裸 6 位 A 股代码默认走 tencent', () => {
    expect(manualInstrumentOf('600519')).toBe('tencent:600519');
    expect(manualInstrumentOf('000001')).toBe('tencent:000001');
  });

  it('裸 sh/sz/bj 前缀也默认走 tencent', () => {
    expect(manualInstrumentOf('sh600519')).toBe('tencent:SH600519');
    expect(manualInstrumentOf('BJ430047')).toBe('tencent:BJ430047');
  });

  it('去掉首尾空白', () => {
    expect(manualInstrumentOf('  tencent:600519  ')).toBe('tencent:600519');
    expect(manualInstrumentOf('  600519 ')).toBe('tencent:600519');
  });

  it.each([
    ['', '空串'],
    ['   ', '空白'],
    [':600519', '缺 venue'],
    ['tencent:', '缺 ticker'],
    ['tencent:600 519', 'ticker 里有空格'],
    ['TENCENT:600519:extra', '第二个冒号'],
    ['1bad:600519', 'venue 以数字开头'],
    ['12345', '5 位数字'],
    ['12345678', '8 位数字'],
    ['BTCUSDT', '不是 A 股代码也没有 venue'],
  ])('拒绝 %s(%s)', (raw) => {
    expect(manualInstrumentOf(raw)).toBeUndefined();
  });
});
