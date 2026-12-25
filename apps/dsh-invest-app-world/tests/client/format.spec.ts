import { describe, expect, it } from 'vitest';
import {
  directionOf,
  formatMetricValue,
  formatSignedPercent,
  formatSignedValue,
  yearLabel,
} from '../../src/client/format.ts';

describe('指标格式', () => {
  it('百分比、年份、人、美元与每个单位的排版', () => {
    expect(formatMetricValue(18.2, 'percent', 'en')).toBe('18.2%');
    expect(formatMetricValue(0.05, 'percent', 'en')).toBe('0.05%');
    expect(formatMetricValue(73.45, 'years', 'zh')).toBe('73.5 岁');
    expect(formatMetricValue(73.45, 'years', 'en')).toBe('73.5 yrs');
    expect(formatMetricValue(8_216_360_214, 'people', 'zh')).toMatch(/[万亿]/);
    expect(formatMetricValue(8_216_360_214, 'people', 'en')).toMatch(/B/);
    expect(formatMetricValue(6.2, 'per1000', 'en')).toBe('6.2 per 1,000');
    expect(formatMetricValue(12.3, 'co2PerCapita', 'zh')).toBe('12.3 吨/人');
    expect(formatMetricValue(12.3, 'micrograms', 'en')).toBe('12.3 µg/m³');
    expect(formatMetricValue(1234, 'cubicMeters', 'en')).toMatch(/m³ per person/);
  });

  it('美元按总额与人次区分', () => {
    const total = formatMetricValue(1_000_000_000_000, 'usdCompact', 'en');
    const per = formatMetricValue(83_000, 'usdPerCapita', 'en');
    expect(total).toContain('$');
    expect(total).toMatch(/T/);
    expect(per).toMatch(/^\$83,000$/);
  });

  it('带符号的变化与方向', () => {
    expect(formatSignedValue(2.5, 'percent', 'en')).toBe('+2.5%');
    expect(formatSignedValue(-2.5, 'percent', 'en')).toBe('−2.5%');
    expect(formatSignedValue(0, 'years', 'en')).toBe('0 yrs');
    expect(formatSignedPercent(3.24, 'en')).toBe('+3.2%');
    expect(formatSignedPercent(-3.24, 'en')).toBe('−3.2%');
    expect(formatSignedPercent(0.03, 'zh')).toBe('+0.03%');
    expect(formatSignedPercent(-0.002, 'en')).toBe('−0.002%');
    expect(directionOf(1)).toBe('up');
    expect(directionOf(-1)).toBe('down');
    expect(directionOf(0)).toBe('flat');
    expect(directionOf(null)).toBe('flat');
  });

  it('年份标签截出前四位，缺值用破折号', () => {
    expect(yearLabel('2024')).toBe('2024');
    expect(yearLabel('2024-Q2')).toBe('2024');
    expect(yearLabel('')).toBe('—');
    expect(yearLabel(null)).toBe('—');
  });
});
