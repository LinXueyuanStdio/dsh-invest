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

/**
 * 意图的 venue 段。
 * @param intent - 订单意图。
 * @returns 小写 venue。
 */
export function intentVenueOf(intent: OrderIntent): string {
  return intent.instrument.venue.toLowerCase();
}

/**
 * 意图的源侧 ticker（裸写法）。
 * @param intent - 订单意图。
 * @returns 源侧 ticker。
 */
export function intentTickerOf(intent: OrderIntent): string {
  return intent.instrument.ticker;
}
