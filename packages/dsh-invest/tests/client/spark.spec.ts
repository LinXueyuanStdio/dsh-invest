import { afterEach, describe, expect, it } from 'vitest';
import { quoteSparkUri, sparkDataUri } from '../../src/client/spark.ts';
import { applyColorScheme, clearColorScheme } from '../../src/client/color-scheme.ts';

afterEach(() => {
  clearColorScheme();
});

describe('sparkDataUri', () => {
  it('点数不足时画不出来', () => {
    expect(sparkDataUri([1], true)).toBeUndefined();
    expect(sparkDataUri(undefined, true)).toBeUndefined();
    expect(sparkDataUri([1, Number.NaN], true)).toBeUndefined();
  });

  it('均价线只在长度对齐时画,面积层可以关掉', () => {
    const withAverage = sparkDataUri([1, 2, 3], true, { average: [1.5, 1.8, 2.2], area: false });
    expect(withAverage).toContain('stroke-dasharray');
    expect(withAverage).not.toContain('polygon');
    expect(sparkDataUri([1, 2, 3], true, { average: [1, 2] })).not.toContain('stroke-dasharray');
  });

  it('横轴按交易时段摆点:盘中只占左边,收盘后才到右边缘', () => {
    /** 解出 data URI 里的 SVG 原文(SVG 被 encodeURIComponent 转过)。 */
    const svgOf = (uri: string | undefined): string => {
      expect(uri).toBeDefined();
      return decodeURIComponent(uri!.replace(/^url\("data:image\/svg\+xml;charset=utf-8,/, '').replace(/"\)$/, ''));
    };
    // 3 个点、整场 240 分钟:最后一点落在 2/239,而不是整宽。
    const intraday = svgOf(sparkDataUri([1, 2, 3], true, {
      width: 120,
      height: 26,
      area: false,
      axis: { start: 0, minutes: 240 },
    }));
    expect(intraday).toContain('points="0.00,26.00 0.50,13.00 1.00,0.00"');
    // 没有横轴(24/7)时仍是按点数铺满。
    const continuous = svgOf(sparkDataUri([1, 2, 3], true, { width: 120, height: 26, area: false }));
    expect(continuous).toContain('points="0.00,26.00 60.00,13.00 120.00,0.00"');
    // 收盘后端点是 239 / (240-1),正好压在右边缘。
    const closed = svgOf(sparkDataUri([1, 2], true, {
      width: 120,
      height: 26,
      area: false,
      axis: { start: 238, minutes: 240 },
    }));
    expect(closed).toContain('points="119.50,26.00 120.00,0.00"');
  });
});

describe('quoteSparkUri', () => {
  it('涨跌按分时首尾价定,配色跟随全局方向', () => {
    applyColorScheme('cn');
    // 10 → 9 是下跌:cn 下用绿。
    expect(quoteSparkUri({ spark: [10, 9] })).toContain('%230ecb81');
    applyColorScheme('intl');
    // 同一个序列在 intl 下用红。
    expect(quoteSparkUri({ spark: [10, 9] })).toContain('%23f6465d');
  });

  it('均价线跟着报价画,面积层不画', () => {
    const uri = quoteSparkUri({ spark: [10, 9, 11], sparkAverage: [10, 9.6, 10.2] });
    expect(uri).toContain('stroke-dasharray');
    expect(uri).not.toContain('polygon');
  });

  it('没有分时就没有走势', () => {
    expect(quoteSparkUri(undefined)).toBeUndefined();
    expect(quoteSparkUri({ spark: [10] })).toBeUndefined();
  });
});
