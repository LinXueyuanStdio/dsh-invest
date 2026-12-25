/**
 * 一条指标横截面的派生量：有效行、色阶域、排名、分位与分布。
 *
 * 只做纯计算，不依赖 React 与 DOM；对外的行数据来自 `worldbank:snapshot`。
 */
import type { CuratedMetric } from '../shared/metrics.ts';
import type { SnapshotRow } from '../shared/contracts.ts';

export interface SnapshotStats {
  readonly count: number;
  readonly mean: number;
  readonly median: number;
  readonly low: number;
  readonly high: number;
}

export interface SnapshotModel {
  readonly rows: readonly SnapshotRow[];
  readonly byId: ReadonlyMap<string, SnapshotRow>;
  readonly stats: SnapshotStats | null;
  /** 色阶域已经按 p02 / p98 收边（少于此数时用 min / max）。 */
  readonly domain: { readonly low: number; readonly high: number } | null;
  readonly scale: 'linear' | 'log';
  readonly ranks: ReadonlyMap<string, number>;
  readonly top: readonly SnapshotRow[];
  readonly bottom: readonly SnapshotRow[];
  readonly gainers: readonly SnapshotRow[];
  readonly decliners: readonly SnapshotRow[];
  readonly histogram: readonly number[];
}

function sortedNumbers(values: readonly number[]): number[] {
  return [...values].sort((left, right) => left - right);
}

function quantile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower] ?? Number.NaN;
  const weight = position - lower;
  return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
}

/** 分位数（输入未排序）。 */
export function quantileOf(values: readonly number[], fraction: number): number {
  return quantile(sortedNumbers(values), fraction);
}

/** 中位数；空数组返回 NaN。 */
export function medianOf(values: readonly number[]): number {
  return quantileOf(values, 0.5);
}

/**
 * 由一行横截面构造派生模型。
 * @param rows - 横截面行。
 * @param metric - 指标定义（色阶与好坏方向）。
 * @param allowedIds - 仅这些国家 / 地区参与统计；缺省全部。
 * @returns 模型。
 */
export function buildSnapshotModel(
  rows: readonly SnapshotRow[],
  metric: CuratedMetric | undefined,
  allowedIds?: ReadonlySet<string>,
): SnapshotModel {
  const valid = rows.filter((row) => allowedIds === undefined || allowedIds.has(row.id));
  const values = valid.map((row) => row.value).filter((value) => Number.isFinite(value));
  const sorted = sortedNumbers(values);
  const scale: 'linear' | 'log' = metric?.scale === 'log' && sorted[0] !== undefined && sorted[0] > 0
    ? 'log'
    : 'linear';
  const transform = (value: number): number => scale === 'log' ? Math.log10(value) : value;
  const transformed = sorted.map(transform);
  const low = sorted.length === 0
    ? Number.NaN
    : sorted.length >= 20 ? quantile(transformed, 0.02) : transformed[0] ?? Number.NaN;
  const high = sorted.length === 0
    ? Number.NaN
    : sorted.length >= 20 ? quantile(transformed, 0.98) : transformed[transformed.length - 1] ?? Number.NaN;
  const stats: SnapshotStats | null = sorted.length === 0
    ? null
    : {
      count: sorted.length,
      mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
      median: quantile(sorted, 0.5),
      low: sorted[0] ?? Number.NaN,
      high: sorted[sorted.length - 1] ?? Number.NaN,
    };

  const byId = new Map(valid.map((row) => [row.id, row]));
  const ranked = [...valid].sort((left, right) => right.value - left.value || left.id.localeCompare(right.id));
  const ranks = new Map(ranked.map((row, index) => [row.id, index + 1]));
  const movers = valid
    .filter((row) => row.changePct !== null && Number.isFinite(row.changePct))
    .sort((left, right) => (right.changePct ?? 0) - (left.changePct ?? 0));
  const bins = 12;
  const histogram = Array.from({ length: bins }, () => 0);
  if (sorted.length > 0 && Number.isFinite(low) && Number.isFinite(high) && high > low) {
    for (const value of sorted) {
      const position = ((transform(value) - low) / (high - low)) * bins;
      const index = Math.min(bins - 1, Math.max(0, Math.floor(position)));
      histogram[index] = (histogram[index] ?? 0) + 1;
    }
  } else if (sorted.length > 0) {
    histogram[0] = sorted.length;
  }
  return {
    rows: valid,
    byId,
    stats,
    domain: Number.isFinite(low) && Number.isFinite(high) ? { low, high } : null,
    scale,
    ranks,
    top: ranked.slice(0, 6),
    bottom: ranked.slice(-6).reverse(),
    gainers: movers.slice(0, 6),
    decliners: movers.slice(-6).reverse(),
    histogram,
  };
}

/**
 * 水平值在 [0,1] 上的位置（不是好坏；好坏由指标方向在颜色层处理）。
 * @param value - 原始数值。
 * @param model - 横截面模型。
 * @returns 0..1；域为空返回 undefined。
 */
export function levelFraction(value: number, model: SnapshotModel): number | undefined {
  const domain = model.domain;
  if (domain === null) return undefined;
  const transformed = model.scale === 'log' && value > 0 ? Math.log10(value) : value;
  if (domain.high === domain.low) return 0.5;
  return Math.min(1, Math.max(0, (transformed - domain.low) / (domain.high - domain.low)));
}

/** 变化值的对称色阶：整张横截面只排一次序。 */
export function changeCap(values: readonly number[]): number | undefined {
  const finite = sortedNumbers(values.filter(Number.isFinite).map(Math.abs));
  if (finite.length === 0) return undefined;
  return quantile(finite, 0.98) || finite[finite.length - 1];
}

export function changeFraction(value: number | null, cap: number | undefined): number | undefined {
  if (value === null || !Number.isFinite(value) || cap === undefined) return undefined;
  if (cap === 0) return 0;
  return Math.min(1, Math.max(-1, value / cap));
}

/** 在给定的有效行里，某个值大于多少比例的国家（0..100）。 */
export function shareBelow(value: number, rows: readonly SnapshotRow[]): number {
  if (rows.length === 0) return 0;
  return rows.filter((row) => row.value < value).length / rows.length * 100;
}
