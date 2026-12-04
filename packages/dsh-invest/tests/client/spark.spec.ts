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
