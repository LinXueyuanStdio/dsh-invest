/**
 * 执行会话盘口：`DepthSnapshot` 的档位 → ticket 的 OrderBookLevel。
 *
 * 取数走 market 的 `orderbook` 通道；这里不猜价格，空盘口返回空数组。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';
import type { DepthSnapshot } from '../shared/detail.ts';

/** 行情 ticker 里的斜杠是目录写法，盘口通道要交易所写法。 */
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
