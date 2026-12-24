/**
 * 策展指标之外的 WDI 指标：用官方名称猜一个可读的单位与色阶。
 *
 * 单位不完美时只影响「怎么显示」，不影响指标的数值；界面保留官方代码与名称，用户
 * 仍可在 World Bank 原目录核对。
 */
import { curatedMetricOf, type CuratedMetric, type MetricScale, type MetricUnit, type WorldLensId } from '../shared/metrics.ts';
import type { SnapshotRow } from '../shared/contracts.ts';

/** 从官方名称提取常见单位。 */
export function inferMetricUnit(name: string): MetricUnit {
  const text = name.toLowerCase();
  if (/per 1,?000|per 1000/.test(text)) return 'per1000';
  if (/per 100,?000/.test(text)) return 'per100k';
  if (/per 1 (?:million|million people)|per million/.test(text)) return 'perMillion';
  if (/co2e\s*\/\s*capita|co2e per capita/.test(text)) return 'co2PerCapita';
  if (/micrograms? per cubic meter/.test(text)) return 'micrograms';
  if (/kg of oil equivalent per capita/.test(text)) return 'kgOil';
  if (/cubic met(?:er|re)s/.test(text) && /per capita/.test(text)) return 'cubicMeters';
  if (/current us\$/.test(text)) {
    return /per capita/.test(text) ? 'usdPerCapita' : 'usdCompact';
  }
  if (/\(years\)|years of|life expectancy/.test(text)) return 'years';
  if (/\(%|percent|percentage|share|ratio|rate\b/.test(text)) return 'percent';
  if (/per 100 people/.test(text)) return 'decimal';
  if (/number|articles|people/.test(text)) return 'count';
  return 'decimal';
}

function inferredScale(unit: MetricUnit, rows: readonly SnapshotRow[]): MetricScale {
  if (unit === 'percent' || unit === 'decimal' || unit === 'years' || unit === 'index') return 'linear';
  const positive = rows.map((row) => row.value).filter((value) => value > 0);
  if (positive.length < 8) return 'linear';
  const high = Math.max(...positive);
  const low = Math.min(...positive);
  return high / low >= 30 ? 'log' : 'linear';
}

/**
 * 当前指标的展示定义：策展表优先，否则从官方名称与横截面推断单位。
 */
export function effectiveMetricOf(
  id: string,
  officialName: string | undefined,
  rows: readonly SnapshotRow[],
  fallbackLens: WorldLensId,
): CuratedMetric {
  const curated = curatedMetricOf(id);
  if (curated !== undefined) return curated;
  const name = officialName ?? id;
  const unit = inferMetricUnit(name);
  return {
    id,
    name: { zh: name, en: name },
    unit,
    better: 'high',
    scale: inferredScale(unit, rows),
    lens: fallbackLens,
  };
}

/** 没有快照时的单位猜测，用于加载中的简述。 */
export function provisionalMetricOf(
  id: string,
  officialName: string | undefined,
  fallbackLens: WorldLensId,
): CuratedMetric {
  const curated = curatedMetricOf(id);
  if (curated !== undefined) return curated;
  const name = officialName ?? id;
  return {
    id,
    name: { zh: name, en: name },
    unit: inferMetricUnit(name),
    better: 'high',
    scale: 'linear',
    lens: fallbackLens,
  };
}
