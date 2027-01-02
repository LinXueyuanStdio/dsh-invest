/**
 * 首页榜的载荷映射：东财的 dataset 形状与首页场景的形状不同时，在这个边界折一次。
 *
 * @module dsh-invest-provider-eastmoney/host/rankings
 */

import { FeedError } from './errors.ts';
import { recordOf } from './parse.ts';

/** 首页人气榜的载荷（场景声明只要求 `items` 是数组）。 */
export interface PopularityItemsPayload {
  readonly items: readonly Readonly<Record<string, unknown>>[];
}

/**
 * `eastmoney:hot-rank` → 首页人气榜的 `items`。
 * @param data - dataset 载荷。
 * @returns 保留有效代码和名次的 `{ items }`。原始空榜允许返回空数组。
 */
export function popularityItemsOf(data: unknown): PopularityItemsPayload {
  const payload = recordOf(data);
  const rows = payload?.rows;
  if (!Array.isArray(rows)) throw new FeedError('upstream-error', '东财人气榜缺少 rows 数组。');
  const items: Array<Readonly<Record<string, unknown>>> = [];
  for (const raw of rows) {
    const row = recordOf(raw);
    if (!row || typeof row.ticker !== 'string' || !/^\d{6}$/.test(row.ticker) || !Number.isFinite(row.rank)) continue;
    items.push(row);
  }
  if (!items.length && (rows.length || (payload?.count !== undefined && payload.count !== 0))) {
    throw new FeedError('upstream-error', '东财人气榜没有可用的排名。');
  }
  return { items };
}
