/**
 * 订单意图里的标的身份。
 *
 * 两个读法：结构化 `intent.instrument`（venue/ticker/market 分开）优先，旧事件
 * 才回退到拆 `intent.instrumentId`。paper 与 live 适配器共用这一份 —— 币安的交易面
 * 写法（ccxt 的 `BTC/USD:BTC`、DAPI 的 `BTCUSD_PERP`）带冒号，各写一份切法迟早漂移。
 *
 * @module dsh-invest-provider-binance/host/intent-instrument
 */

import type { OrderIntent } from 'dsh-invest';
import { parseInstrument } from 'dsh-invest/identity';

/**
 * `BINANCE:BTCUSDT` → venue 段；没有段时 undefined。
 *
 * 交易面的 ccxt 写法（`BTC/USD:BTC`）也带冒号，但冒号前是**交易对**而不是
 * venue。判据是「冒号前只有 venue 允许的字符」：含 `/` 就不是 venue。
 * @param instrumentId - 交易面标的。
 * @returns 小写 venue（聚合器的 `.` 命名空间取第一段）；不是 venue 前缀时 undefined。
 */
export function venueOfInstrumentId(instrumentId: string): string | undefined {
  const parsed = parseInstrument(instrumentId);
  if (parsed === undefined) return undefined;
  // 聚合器的 `.` 命名空间取第一段（`ccxt.coinbase` → `ccxt`）。
  return parsed.venue.split('.')[0];
}

/**
 * 意图的 venue 段：结构化身份优先，旧事件才拆 `instrumentId`。
 * @param intent - 订单意图。
 * @returns 小写 venue；没有前缀时 undefined。
 */
export function intentVenueOf(intent: OrderIntent): string | undefined {
  const ref = intent.instrument;
  return ref === undefined ? venueOfInstrumentId(intent.instrumentId) : ref.venue.toLowerCase();
}

/**
 * 意图的源侧 ticker（行情面写法，可带市场键前缀）。
 *
 * 结构化身份把 venue 与 ticker 分开存，市场键单独在 `market` 上；这里按行情面的
 * 语法接回去，交给 `upstreamSymbolOf` 折上游写法。
 * @param intent - 订单意图。
 * @returns 行情面 ticker。
 */
export function intentTickerOf(intent: OrderIntent): string {
  const ref = intent.instrument;
  if (ref === undefined) return intent.instrumentId;
  return ref.market === undefined ? ref.ticker : `${ref.market}:${ref.ticker}`;
}
