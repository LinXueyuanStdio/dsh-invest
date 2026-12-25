import { describe, expect, it } from 'vitest';
import { curatedMetricOf } from '../../src/shared/metrics.ts';
import type { SnapshotRow } from '../../src/shared/contracts.ts';
import {
  buildSnapshotModel,
  changeFraction,
  changeCap,
  levelFraction,
  medianOf,
  quantileOf,
} from '../../src/client/snapshot-model.ts';

function row(id: string, value: number, previous: number | null): SnapshotRow {
  return {
    id,
    name: id,
    value,
    date: '2024',
    previous: previous === null ? null : { value: previous, date: '2023' },
    change: previous === null ? null : value - previous,
    changePct: previous === null || previous === 0 ? null : (value - previous) / Math.abs(previous) * 100,
  };
}

const ROWS: readonly SnapshotRow[] = [
  row('CHN', 100, 80),
  row('USA', 50, 100),
  row('IND', 20, 10),
  row('BRA', 70, 60),
];

describe('横截面派生模型', () => {
  it('分位数与中位数', () => {
    expect(medianOf([1, 2, 3, 4])).toBe(2.5);
    expect(quantileOf([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(Number.isNaN(medianOf([]))).toBe(true);
  });

  it('统计、排名、领先 / 落后与变化最大', () => {
    const model = buildSnapshotModel(ROWS, curatedMetricOf('NY.GDP.PCAP.CD'));
    expect(model.rows).toHaveLength(4);
    expect(model.stats).toMatchObject({ count: 4, median: 60, mean: 60 });
    expect(model.ranks.get('CHN')).toBe(1);
    expect(model.ranks.get('IND')).toBe(4);
    expect(model.top.map((one) => one.id)).toEqual(['CHN', 'BRA', 'USA', 'IND']);
    expect(model.bottom.map((one) => one.id)).toEqual(['IND', 'USA', 'BRA', 'CHN']);
    expect(model.gainers.map((one) => one.id)).toEqual(['IND', 'CHN', 'BRA', 'USA']);
    expect(model.decliners[0]?.id).toBe('USA');
    expect(model.histogram.reduce((sum, value) => sum + value, 0)).toBe(4);
  });

  it('允许按国家集合过滤；排行里不会混入未授权的聚合区', () => {
    const model = buildSnapshotModel(ROWS, undefined, new Set(['CHN', 'BRA']));
    expect(model.rows.map((one) => one.id)).toEqual(['CHN', 'BRA']);
    expect(model.stats?.count).toBe(2);
    expect(model.ranks.size).toBe(2);
  });

  it('水平位置与变化位置都被 clamp 到 0..1 / −1..1', () => {
    const model = buildSnapshotModel(ROWS, curatedMetricOf('NY.GDP.PCAP.CD'));
    expect(levelFraction(20, model)).toBe(0);
    expect(levelFraction(100, model)).toBe(1);
    expect(levelFraction(0, model)).toBe(0);
    expect(levelFraction(1000, model)).toBe(1);
    expect(changeFraction(1000, changeCap([1, -2, 3]))).toBe(1);
    expect(changeFraction(-1000, changeCap([1, -2, 3]))).toBe(-1);
    expect(changeFraction(null, changeCap([1, 2]))).toBeUndefined();
    expect(changeFraction(0, changeCap([0, 0]))).toBe(0);
    expect(changeCap([Number.NaN, Infinity])).toBeUndefined();
    expect(changeCap([-100, 50])).toBe(99);
  });

  it('空数据是空模型，不把缺失当零', () => {
    const model = buildSnapshotModel([], curatedMetricOf('NY.GDP.PCAP.CD'));
    expect(model.stats).toBeNull();
    expect(model.domain).toBeNull();
    expect(model.rows).toEqual([]);
    expect(model.histogram.every((value) => value === 0)).toBe(true);
  });
});
