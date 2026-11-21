/**
 * 执行会话盘口：把宿主 detail 的 depth 快照折成 ticket 的 OrderBookLevel。
 *
 * 这里只做 wire → view 的映射，不猜价格：抓取失败、not-covered、空盘口都返回
 * 空数组，由 ticket 显示真实空态。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 行情 ticker 里的斜杠是目录写法，detail 路由要交易所写法。 */
export function depthTickerOf(instrument: string): string {
  return instrument.includes('/') ? instrument.replaceAll('/', '') : instrument;
}

/** 读一次盘口；永不抛错，失败折叠成空数组。 */
export async function loadDepthLevels(
  doFetch: FetchLike,
  venue: string,
  instrument: string,
): Promise<readonly OrderBookLevel[]> {
  try {
    const response = await doFetch(
      `/dsh-invest/detail/${encodeURIComponent(venue)}/${encodeURIComponent(depthTickerOf(instrument))}/depth`,
      {},
    );
    if (!response.ok) return [];
    const body = await response.json() as {
      ok?: boolean;
      data?: { asks?: readonly { price: number; volume: number }[]; bids?: readonly { price: number; volume: number }[] };
    };
    if (body.ok !== true || body.data === undefined) return [];
    return [
      ...(body.data.asks ?? []).map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'ask' as const })),
      ...(body.data.bids ?? []).map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'bid' as const })),
    ];
  } catch {
    return [];
  }
}
