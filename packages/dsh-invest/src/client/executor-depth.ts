/**
 * 执行会话盘口：把宿主 detail 的 depth 快照折成 ticket 的 OrderBookLevel。
 *
 * 这里只做 wire → view 的映射，不猜价格：抓取失败、not-covered、空盘口都返回
 * 空数组，由 ticket 显示真实空态。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';
import type { DetailStream } from './detail-stream.ts';
import type { DepthSnapshot } from '../shared/detail.ts';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 行情 ticker 里的斜杠是目录写法，detail 路由要交易所写法。 */
export function depthTickerOf(instrument: string): string {
  return instrument.includes('/') ? instrument.replaceAll('/', '') : instrument;
}

/** DepthSnapshot 的档位 → ticket 的 OrderBookLevel；HTTP 首屏与 WS 推送共用。 */
export function depthLevelsOf(data: Pick<DepthSnapshot, 'asks' | 'bids'>): readonly OrderBookLevel[] {
  return [
    ...data.asks.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'ask' as const })),
    ...data.bids.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'bid' as const })),
  ];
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
    return depthLevelsOf({ asks: body.data.asks ?? [], bids: body.data.bids ?? [] });
  } catch {
    return [];
  }
}

/**
 * 订阅盘口推送：与图表 tab 的详情面板共用 `/dsh-invest/detail/ws` 的 depth section。
 * HTTP 快照仍负责首屏；这里只交付后续快照，断线时 DetailStream 自己重连。
 * 失败不回调空数组，让 ticket 保留上一份盘口。
 */
export function subscribeDepthLevels(
  stream: DetailStream,
  venue: string,
  instrument: string,
  locale: 'zh' | 'en',
  onLevels: (levels: readonly OrderBookLevel[]) => void,
): () => void {
  return stream.subscribe(
    { venue, ticker: depthTickerOf(instrument), section: 'depth', locale },
    (response) => {
      if (response.ok === true) onLevels(depthLevelsOf(response.data as DepthSnapshot));
    },
    () => { /* 保留上一份；DetailStream 会自动重连 */ },
  );
}
