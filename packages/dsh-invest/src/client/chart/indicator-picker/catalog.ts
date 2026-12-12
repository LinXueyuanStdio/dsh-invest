/**
 * Native 指标目录的纯数据层。
 *
 * family 与主副图由 type 关键字补齐；Vela 的 availableNativeIndicators() 只给
 * title/supported/present/multiInstance，没有分类。未知 type 一律归 other，避免
 * 用标题猜。
 *
 * @module dsh-invest/client/chart/indicator-picker/catalog
 */

import type { NativeIndicatorMeta, IndicatorHandleView } from '../../../shared/chart-contributions/types.ts';
import type { IndicatorFamily, NativeEntry, NativeFilter } from './types.ts';

/** 热门原生 type；顺序固定，缺失项直接跳过。 */
export const POPULAR_TYPES: readonly string[] = [
  'moving-average',
  'bollinger-bands',
  'rsi',
  'macd',
  'average-true-range',
  'vwap',
  'supertrend',
  'stochastic',
  'ichimoku-cloud',
  'keltner-channels',
];

/** family 文案顺序。 */
export const FAMILIES: readonly IndicatorFamily[] = [
  'trend', 'channel', 'momentum', 'volatility', 'volume', 'statistics', 'cycle', 'other',
];

/** 不占价格轴的 type；其余按主图处理。 */
const SUBCHART = new Set([
  'volume', 'vpvr', 'obv', 'net-volume', 'accumulation-distribution',
  'chaikin-money-flow', 'chaikin-oscillator', 'ease-of-movement', 'force-index',
  'klinger-oscillator', 'money-flow-index', 'negative-volume-index',
  'positive-volume-index', 'price-volume-trend', 'volume-oscillator', 'pvo',
  'volume-flow-indicator', 'intraday-intensity', 'rsi', 'stochastic',
  'stochastic-rsi', 'macd', 'ppo', 'awesome-oscillator', 'accelerator-oscillator',
  'commodity-channel-index', 'williams-percent-r', 'chande-momentum-oscillator',
  'connors-rsi', 'fisher-transform', 'trix', 'true-strength-index', 'smi-ergodic',
  'schaff-trend-cycle', 'know-sure-thing', 'coppock-curve',
  'detrended-price-oscillator', 'rate-of-change', 'momentum', 'ultimate-oscillator',
  'relative-vigor-index', 'relative-volatility-index', 'balance-of-power',
  'elder-ray', 'ttm-squeeze', 'accumulative-swing-index', 'rank-correlation-index',
  'majority-rule', 'advance-decline', 'average-directional-index', 'vortex-indicator',
  'trend-strength-index', 'chop-zone', 'average-true-range', 'historical-volatility',
  'volatility-close-to-close', 'volatility-ohlc', 'volatility-zero-trend',
  'chaikin-volatility', 'mass-index', 'standard-deviation', 'standard-error',
  'ulcer-index', 'choppiness-index', 'correlation-coefficient', 'correlation-log',
]);

/** 按 type 给 family；未知归 other。 */
export function familyOfType(type: string): IndicatorFamily {
  if (/^(volume|vpvr|obv|net-volume|accumulation-distribution|chaikin-money-flow|chaikin-oscillator|ease-of-movement|force-index|klinger-oscillator|money-flow-index|negative-volume-index|positive-volume-index|price-volume-trend|volume-oscillator|pvo|volume-flow-indicator|intraday-intensity)$/.test(type)) return 'volume';
  if (/(bollinger|percent-b|bandwidth|keltner|donchian|moving-average-channel|standard-error-bands|volatility-index|chandelier|chande-kroll|supertrend)/.test(type)) return 'channel';
  if (/(rsi|stochastic|macd|ppo|awesome|accelerator|commodity-channel|williams-percent|chande-momentum|connors|fisher|trix|true-strength|smi-ergodic|schaff|know-sure|coppock|detrended|rate-of-change|momentum|ultimate|relative-vigor|relative-volatility|balance-of-power|elder-ray|ttm-squeeze|accumulative-swing|rank-correlation|majority-rule|advance-decline)/.test(type)) return 'momentum';
  if (/(atr|average-true-range|historical-volatility|volatility-|chaikin-volatility|mass-index|standard-deviation|standard-error|ulcer|choppiness)/.test(type)) return 'volatility';
  if (/(correlation|linear-regression|standard)/.test(type)) return 'statistics';
  if (/(cycle|sine|hilbert)/.test(type)) return 'cycle';
  if (/(moving-average|sma|ema|rma|zlema|vidya|ma-envelope|lsma|linear-regression-slope|ma-cross|ema-cross|guppy|aroon|adx|average-directional|vortex|trend-strength|chop-zone|alligator|gator|ichimoku|parabolic-sar|pivot-points|52-week|zigzag|williams-fractal|median-price|typical-price|average-price|vwap)/.test(type)) return 'trend';
  return 'other';
}

/** native 是否画在主图。 */
export function overlayOfType(type: string): boolean {
  return !SUBCHART.has(type);
}

/** 把 Vela 目录和当前 handle 合成条目。 */
export function nativeEntries(
  metas: readonly NativeIndicatorMeta[],
  handles: readonly IndicatorHandleView[],
): NativeEntry[] {
  const counts = new Map<string, number>();
  for (const handle of handles) {
    if (handle.nativeType === undefined) continue;
    counts.set(handle.nativeType, (counts.get(handle.nativeType) ?? 0) + 1);
  }
  return metas.map((meta) => ({
    id: `native:${meta.type}`,
    type: meta.type,
    title: meta.title,
    family: familyOfType(meta.type),
    overlay: overlayOfType(meta.type),
    supported: meta.supported,
    multiInstance: meta.multiInstance === true,
    ...(meta.beta === true ? { beta: true } : {}),
    presentCount: counts.get(meta.type) ?? 0,
  }));
}

/** 搜索评分：完全匹配、前缀、标题包含、type 包含。 */
export function scoreOf(entry: NativeEntry, query: string): number {
  if (query === '') return 0;
  const title = entry.title.toLowerCase();
  if (title === query) return 0;
  if (title.startsWith(query)) return 1;
  if (title.includes(query)) return 2;
  if (entry.type.includes(query)) return 3;
  return 4;
}

/** 过滤并排序。 */
export function filterEntries(entries: readonly NativeEntry[], filter: NativeFilter): NativeEntry[] {
  const query = filter.query.trim().toLowerCase();
  let rows = entries.filter((entry) => {
    if (filter.families.size > 0 && !filter.families.has(entry.family)) return false;
    if (query !== '' && scoreOf(entry, query) >= 4) return false;
    if (filter.tab === 'onChart') return entry.presentCount > 0;
    if (filter.tab === 'popular') return POPULAR_TYPES.includes(entry.type);
    return true;
  });
  if (filter.tab === 'popular' && query === '') {
    const order = new Map(POPULAR_TYPES.map((type, index) => [type, index]));
    rows = rows.sort((left, right) => (order.get(left.type) ?? 99) - (order.get(right.type) ?? 99));
  } else if (query !== '') {
    rows = rows.sort((left, right) => scoreOf(left, query) - scoreOf(right, query)
      || left.title.localeCompare(right.title, 'zh-Hans-CN'));
  } else {
    rows = rows.sort((left, right) => left.title.localeCompare(right.title, 'zh-Hans-CN'));
  }
  return rows;
}

/** 目录按 family 分组时的顺序。 */
export function groupByFamily(entries: readonly NativeEntry[]): ReadonlyArray<{ family: IndicatorFamily; rows: readonly NativeEntry[] }> {
  return FAMILIES.map((family) => ({ family, rows: entries.filter((entry) => entry.family === family) }))
    .filter((group) => group.rows.length > 0);
}
