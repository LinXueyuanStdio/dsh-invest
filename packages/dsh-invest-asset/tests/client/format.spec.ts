/**
 * 数值格式化:同一笔钱在汇总卡、卡片与持仓表里必须长得一样。
 */

import { describe, expect, it } from 'vitest';
import {
  MISSING,
  formatClock,
  formatMoney,
  formatPct,
  formatPrice,
  formatQty,
  formatSignedMoney,
  formatWeight,
  pnlTone,
} from '../../src/client/format.ts';

describe('金额', () => {
  it('两位小数、千分位,负号在货币符号前', () => {
    expect(formatMoney(1234.5)).toBe('$1,234.50');
    expect(formatMoney(-1234.5)).toBe('-$1,234.50');
    expect(formatMoney(0)).toBe('$0.00');
    // -0 不是亏损,不该画出 -$0.00。
    expect(formatMoney(-0)).toBe('$0.00');
    expect(formatMoney(undefined)).toBe(MISSING);
    expect(formatMoney(Number.NaN)).toBe(MISSING);
  });

  it('带符号金额只给正数加 +', () => {
    expect(formatSignedMoney(12.3)).toBe('+$12.30');
    expect(formatSignedMoney(0)).toBe('$0.00');
    expect(formatSignedMoney(-12.3)).toBe('-$12.30');
  });

  it('价格最多 8 位小数,小额币价不被四舍五入成 0.00', () => {
    expect(formatPrice(0.00001234)).toBe('0.00001234');
    expect(formatPrice(65_000)).toBe('65,000.00');
    expect(formatPrice(undefined)).toBe(MISSING);
  });

  it('数量最多 8 位小数、去掉尾零', () => {
    expect(formatQty(12)).toBe('12');
    expect(formatQty(1.5)).toBe('1.5');
    expect(formatQty(0.00000001)).toBe('0.00000001');
    expect(formatQty(-2)).toBe('-2');
    expect(formatQty(undefined)).toBe(MISSING);
  });

  it('百分比与权重', () => {
    expect(formatPct(2.48)).toBe('+2.48%');
    expect(formatPct(-0.14)).toBe('-0.14%');
    expect(formatPct(0)).toBe('0.00%');
    expect(formatPct(undefined)).toBe(MISSING);
    expect(formatWeight(0.619047619)).toBe('+61.90%');
    expect(formatWeight(-0.2666)).toBe('-26.66%');
    expect(formatWeight(undefined)).toBe(MISSING);
  });
});

describe('时间与配色', () => {
  it('时钟按 UTC 口径,缺失不画 1970', () => {
    expect(formatClock(0)).toBe(MISSING);
    expect(formatClock(Number.NaN)).toBe(MISSING);
    expect(formatClock(Date.UTC(2026, 10, 15, 9, 5, 7))).toBe('09:05:07');
  });

  it('0 是 flat,NaN 不冒充 up', () => {
    expect(pnlTone(1)).toBe('up');
    expect(pnlTone(-1)).toBe('down');
    expect(pnlTone(0)).toBe('flat');
    expect(pnlTone(Number.NaN)).toBe('flat');
  });
});
