/**
 * 上游 URL 的拼法(只此一处)。
 *
 * Gamma 的列表页用 `offset` 分页、单页上限 100;`prices-history` 用
 * `tokenId` + `start`/`end` + `bucketSeconds`（秒）。
 * token id 是 77 位十进制,`tokenId` 参数必须原样发,不能截断或转成浮点。
 *
 * @module dsh-invest-provider-polymarket/host/urls
 */

import {
  CATALOG_PAGE_SIZE,
  DATA_API_BASE,
  EVENT_KEYSET_PAGE_SIZE,
  GAMMA_BASE,
  PRICES_HISTORY_MAX_WINDOW_SECONDS,
} from '../shared/descriptor.ts';

/**
 * 一页活跃市场。
 *
 * 过滤条件(`active` / `closed=false` / `enableOrderBook`)是目录的语义,不是优化:
 * 没有订单簿的市场画不出图,已关闭的市场不该出现在「可交易」的列表里。
 * @param page - 页码(0 起)。
 * @param order - 默认按累计成交额，行情页按最近 24 小时成交额。
 * @param base - Gamma origin(测试/镜像可换)。
 * @returns 请求 URL。
 */
export function marketListUrl(
  page: number,
  base: string = GAMMA_BASE,
  order: 'volumeNum' | 'volume24hr' = 'volumeNum',
): string {
  const offset = Math.max(0, Math.floor(page)) * CATALOG_PAGE_SIZE;
  const params = new URLSearchParams({
    limit: String(CATALOG_PAGE_SIZE),
    offset: String(offset),
    active: 'true',
    closed: 'false',
    enableOrderBook: 'true',
    order,
    ascending: 'false',
  });
  return `${base}/markets?${params.toString()}`;
}

/** 排名会在翻页期间变化，沿用上游的排序锚点。 */
export function predictionListUrl(cursor?: string): string {
  const url = new URL(marketListUrl(0, GAMMA_BASE, 'volume24hr'));
  url.pathname = '/markets/keyset';
  url.searchParams.delete('offset');
  url.searchParams.set('include_tag', 'true');
  if (cursor) url.searchParams.set('after_cursor', cursor);
  return url.href;
}

/**
 * 一个市场的详情(回查 token id / 展示字段)。
 * @param marketId - 已校验过的数字 market id。
 * @param base - Gamma origin。
 * @returns 请求 URL。
 */
export function eventKeysetUrl(cursor: string | undefined, base: string = GAMMA_BASE): string {
  const params = new URLSearchParams({
    limit: String(EVENT_KEYSET_PAGE_SIZE),
    active: 'true',
    closed: 'false',
  });
  if (cursor !== undefined) params.set('cursor', cursor);
  return `${base}/events/keyset?${params.toString()}`;
}

/**
 * 一个市场的详情(回查 token id / 展示字段)。
 * @param marketId - 已校验过的数字 market id。
 * @param base - Gamma origin。
 * @returns 请求 URL。
 */
export function marketUrl(marketId: string, base: string = GAMMA_BASE): string {
  return `${base}/markets/${encodeURIComponent(marketId)}`;
}

/**
 * 一段概率序列。
 *
 * 窗口按 15 天切片，保证最细粒度也能装入一页。
 * @param tokenId - CLOB token id(十进制字符串)。
 * @param startSeconds - 窗口起点(秒,含)。
 * @param endSeconds - 窗口终点(秒,含)。
 * @param fidelityMinutes - 采样粒度(分钟)。
 * @param base - Data API origin。
 * @returns 请求 URL。
 */
export function pricesHistoryUrl(
  tokenId: string,
  startSeconds: number,
  endSeconds: number,
  fidelityMinutes: number,
  base: string = DATA_API_BASE,
): string {
  const end = Math.max(0, Math.floor(endSeconds));
  const start = Math.max(0, Math.floor(startSeconds));
  const clampedStart = Math.max(start, end - PRICES_HISTORY_MAX_WINDOW_SECONDS);
  const params = new URLSearchParams({
    tokenId,
    start: String(clampedStart),
    end: String(end),
    bucketSeconds: String(Math.max(1, Math.floor(fidelityMinutes)) * 60),
    limit: '5000',
  });
  return `${base}/v2/prices-history?${params.toString()}`;
}
