import { describe, expect, it } from 'vitest';
import {
  bar, barFromJson, columnsFor, dataFor, TIMEFRAMES, TF_MS, validateBar,
} from '../../../src/host/lake/types.ts';
import type { Bar } from '../../../src/shared/market/series.ts';

describe('lake types', () => {
  it('TF_MS 覆盖全部 11 个周期', () => {
    expect(TIMEFRAMES).toHaveLength(11);
    for (const tf of TIMEFRAMES) expect(TF_MS[tf]).toBeGreaterThan(0);
    expect(TF_MS['1h']).toBe(3_600_000);
    expect(TF_MS['1d']).toBe(86_400_000);
  });

  it('dataFor 把 INT64 列写成 bigint', () => {
    const cols = dataFor('trade', [bar(1_729_900_800_000, 1, 2, 0, 1.5)], 'binance:usdm:BTCUSDT');
    const byName = new Map(cols.map((c) => [c.name, c]));
    expect(typeof byName.get('eventTime')?.data[0]).toBe('bigint');
    expect(byName.get('instrumentId')?.data[0]).toBe('binance:usdm:BTCUSDT');
    expect(byName.get('rev')?.data[0]).toBe(-1n);
    expect(byName.get('kt')?.data[0]).toBe(-1n);
  });

  it('barFromJson 丢弃缺字段的坏行', () => {
    expect(barFromJson('{"eventTime":1}')).toBeUndefined();
    expect(barFromJson(null)).toBeUndefined();
    expect(barFromJson({ eventTime: 1, open: 1, high: 2, low: 0, close: 1.5 })).toBeDefined();
  });

  it('validateBar 拒绝缺字段与多余字段', () => {
    expect(validateBar(bar(1, 1, 2, 0, 1.5))).toBeUndefined();
    expect(validateBar({ eventTime: 1, open: 1, high: 2, low: 0 } as Bar)).toMatch(/close/);
    expect(validateBar({ ...bar(1, 1, 2, 0, 1), extra: 1 } as Bar)).toMatch(/extra/);
  });

  it('columnsFor 给出 8 个 OHLCV 列', () => {
    expect(columnsFor('trade').map((c) => c.name)).toEqual([
      'eventTime', 'open', 'high', 'low', 'close', 'volume', 'amount', 'openInterest',
    ]);
  });
});
