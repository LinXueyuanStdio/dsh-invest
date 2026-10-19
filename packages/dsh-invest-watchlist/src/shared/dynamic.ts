/**
 * 动态分组的数据源清单（host/client 共用）。
 *
 * 一个动态分组可以同时从多个**真实**数据源取候选池；选股问句只在这个并集里挑。
 * 清单是白名单：host 不接受客户端送来的任意 venue。
 *
 * @module dsh-invest-watchlist/shared/dynamic
 */

/** 当前支持动态候选池的数据源。 */
export const DYNAMIC_SOURCES = [
  { id: 'binance', label: 'Binance' },
  { id: 'coinbase', label: 'Coinbase' },
  { id: 'hyperliquid', label: 'Hyperliquid' },
] as const;

/** 数据源 id。 */
export type DynamicSourceId = (typeof DYNAMIC_SOURCES)[number]['id'];

/** 默认只开 Binance：保持与旧动态分组一致的候选池大小与延迟。 */
export const DEFAULT_DYNAMIC_SOURCES: readonly DynamicSourceId[] = ['binance'];

/** 支持的数据源 id 集合。 */
const SOURCE_IDS: ReadonlySet<string> = new Set(DYNAMIC_SOURCES.map((source) => source.id));

/** 判断一个字符串是不是支持的数据源。 */
export function isDynamicSource(value: unknown): value is DynamicSourceId {
  return typeof value === 'string' && SOURCE_IDS.has(value);
}

/**
 * 规整数据源列表：去重、保序、只留白名单；空列表返回默认。
 * @param raw - 未校验的列表。
 * @returns 至少一个合法数据源。
 */
export function normalizeDynamicSources(raw: unknown): DynamicSourceId[] {
  const list = Array.isArray(raw)
    ? raw.filter(isDynamicSource)
    : [];
  const unique = [...new Set(list)];
  return unique.length === 0 ? [...DEFAULT_DYNAMIC_SOURCES] : unique;
}
