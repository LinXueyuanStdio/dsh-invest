/**
 * 交易页共用的数值格式化与 tone 判定。
 *
 * 金额与百分比都**固定**小数位:同一个数字在列表、详情、Run 页必须长得一样,
 * 而 `Intl` 的默认写法会把 `$200.00` 写成 `$200`、把零写成 `-$0.00`。
 * tone 的判据是符号而不是真值 —— 0 必须落在 flat(中性色),不能被当成 up。
 * @module tests/client/trading-format
 */

import { describe, expect, test } from 'vitest';
import { formatMoney, formatPct, formatSignedMoney, pnlTone, runTone } from '../../src/client/trading-format.ts';

describe('formatMoney', () => {
  test('金额带千分位、固定两位小数,默认货币符号是 $', () => {
    expect(formatMoney(10248.06)).toBe('$10,248.06');
    // 整数也要补两位:设计稿的 `$200.00` 与 `$81,900.00` 都是这种写法。
    expect(formatMoney(200)).toBe('$200.00');
  });

  test('缺失或非有限数显示破折号,不编造 0', () => {
    expect(formatMoney(undefined)).toBe('—');
    expect(formatMoney(Number.NaN)).toBe('—');
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe('—');
  });

  test('零不带负号', () => {
    expect(formatMoney(0)).toBe('$0.00');
    // `-0` 在 JavaScript 里 `< 0` 为假,但直接交给 Intl 会得到 `-$0.00`。
    expect(formatMoney(-0)).toBe('$0.00');
  });

  test('负号在货币符号之前', () => {
    expect(formatMoney(-248.06)).toBe('-$248.06');
  });

  test('货币参数是显示符号(而不是 ISO 代码)', () => {
    expect(formatMoney(1000, '¥')).toBe('¥1,000.00');
    expect(formatMoney(-1000, 'USDT ')).toBe('-USDT 1,000.00');
  });
});

describe('formatSignedMoney', () => {
  test('正数带 +,负数与零沿用金额写法', () => {
    expect(formatSignedMoney(248.06)).toBe('+$248.06');
    expect(formatSignedMoney(12)).toBe('+$12.00');
    expect(formatSignedMoney(-14.2)).toBe('-$14.20');
    expect(formatSignedMoney(0)).toBe('$0.00');
  });

  test('非有限数仍然只显示破折号(不能出现 +—)', () => {
    expect(formatSignedMoney(Number.NaN)).toBe('—');
  });
});

describe('formatPct', () => {
  test('正数带 +、固定两位小数,零不带符号', () => {
    expect(formatPct(2.48)).toBe('+2.48%');
    expect(formatPct(14.2)).toBe('+14.20%');
    expect(formatPct(0)).toBe('0.00%');
    expect(formatPct(-0.14)).toBe('-0.14%');
  });

  test('digits 控制小数位', () => {
    expect(formatPct(2.4, 1)).toBe('+2.4%');
    expect(formatPct(2.4, 0)).toBe('+2%');
  });

  test('缺失或非有限数显示破折号', () => {
    expect(formatPct(undefined)).toBe('—');
    expect(formatPct(Number.NaN)).toBe('—');
  });
});

describe('pnlTone', () => {
  test('按符号分档,0 是 flat', () => {
    expect(pnlTone(0)).toBe('flat');
    expect(pnlTone(1)).toBe('up');
    expect(pnlTone(-1)).toBe('down');
    // 非有限数不能冒充 up:NaN 比较全假,落到 flat。
    expect(pnlTone(Number.NaN)).toBe('flat');
  });
});

describe('runTone', () => {
  test('五个 Run 状态各自对应一个 tone', () => {
    expect(runTone('running')).toBe('ok');
    expect(runTone('paused')).toBe('warn');
    expect(runTone('stopped')).toBe('idle');
    expect(runTone('created')).toBe('idle');
    expect(runTone('interrupted')).toBe('error');
  });
});
