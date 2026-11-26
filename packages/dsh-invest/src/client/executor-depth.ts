/**
 * 执行会话盘口：`orderbook` 通道的查询与 `DepthSnapshot` → ticket 的档位。
 *
 * 取数走 market 的 `orderbook` 通道；这里不猜价格，空盘口返回空数组。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';
import type { DepthSnapshot } from '../shared/detail.ts';
import type { BookQuery } from './stream-types.ts';
import { marketIdentityOfTicker } from './chart/venue-market.ts';

/**
 * instrument → 盘口查询。
 *
 * instrument 已经是行情面 ticker（`linear-usdt:BTC/USDT:USDT`、`700.HK`），
 * 盘口与图表/详情读的是同一份身份，**不要**再按上游符号改写它：把
 * `ANT/USDT:USDT` 的斜杠去掉会得到 `ANTUSDT:USDT`，provider 会把它读成
 * 「venue=ANTUSDT、symbol=USDT」并订阅一个不存在的标的 —— 首帧永远不来，
 * 盘口停在空态，而同一个标的的 K 线/报价是通的。
 *
 * 市场键前缀（`linear-usdt:` / `inverse-btc:`）是唯一自带的市场身份，照抄给
 * 宿主；没有前缀时由 provider 按自己的符号语法判断市场。
 */
export function bookQueryOf(venue: string, instrument: string): BookQuery {
  const identity = marketIdentityOfTicker(instrument);
  return {
    venue,
    ticker: instrument,
    ...(identity === undefined ? {} : { family: identity.family }),
    ...(identity?.contract === undefined ? {} : { contract: identity.contract }),
  };
}

/** DepthSnapshot 的档位 → ticket 的 OrderBookLevel；首屏与推送共用。 */
export function depthLevelsOf(data: Pick<DepthSnapshot, 'asks' | 'bids'>): readonly OrderBookLevel[] {
  return [
    ...data.asks.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'ask' as const })),
    ...data.bids.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'bid' as const })),
  ];
}
