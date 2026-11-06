/**
 * CoinGecko 的请求 URL。
 *
 * Key **不进 URL**:CoinGecko 的 demo Key 走 `x-cg-demo-api-key` 请求头,而 URL
 * 会进代理日志、错误消息与「最近请求」这类诊断 —— 用头就把 Key 从这些地方拿掉了。
 *
 * @module dsh-invest-provider-coingecko/host/url
 */

import { API_BASE, COINS_PATH, COIN_QUERY, SEARCH_PATH } from '../shared/descriptor.ts';

/**
 * 币种搜索 URL。
 * @param base - 归一化后的币种代码(`BTC`)。
 * @param baseUrl - 端点 origin(测试可换)。
 * @returns 完整 URL(不含 Key)。
 */
export function searchUrl(base: string, baseUrl: string = API_BASE): string {
  return `${baseUrl}${SEARCH_PATH}?${new URLSearchParams({ query: base }).toString()}`;
}

/**
 * 币种资料 URL。
 * @param id - CoinGecko 币种 id(`bitcoin` / `shiba-inu`)。
 * @param baseUrl - 端点 origin(测试可换)。
 * @returns 完整 URL(不含 Key)。
 */
export function coinUrl(id: string, baseUrl: string = API_BASE): string {
  return `${baseUrl}${COINS_PATH}/${encodeURIComponent(id)}?${COIN_QUERY}`;
}
