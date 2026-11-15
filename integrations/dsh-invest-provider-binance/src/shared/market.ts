/**
 * 合并身份之后的 ticker 语法。
 *
 * 现货与 USDⓈ-M 永续在 Binance 用同一套 symbol（`BTCUSDT`），单看 ticker 分不出来；
 * 而旧 `Venue.bars` 只有 ticker、没有市场轴。行情面因此把**市场键写进 ticker**：
 * 线性永续是 `<marketKey>:<symbol>`（`linear-usdt:BTCUSDT`），调用 Binance futures
 * API 前再摘掉前缀。这样完整的 instrument 就是 `BINANCE:linear-usdt:BTCUSDT`，
 * 现货 `BINANCE:BTCUSDT` 与 COIN-M `BINANCE:BTCUSD_PERP` 各自唯一。
 *
 * 不用后缀（`.P`）：后缀会和真实 symbol 的尾部混在一起，`symbol.endsWith('.P')`
 * 这种判断在大小写与带空格的手写输入上都不稳；市场键放前面是显式的。
 *
 * @module dsh-invest-provider-binance/shared/market
 */

import { marketKey } from 'dsh-invest/identity';
import type { MarketKey } from 'dsh-invest';

/** 现货市场键。 */
export const SPOT_MARKET = marketKey('spot');

/** 线性 USDⓈ-M 永续市场键（`perp` + `linear/USDT`）。 */
export const LINEAR_MARKET = marketKey('perp', { margin: 'linear', settle: 'USDT' });

/** 反向 COIN-M 永续市场键（`perp` + `inverse/BTC`）。 */
export const INVERSE_MARKET = marketKey('perp', { margin: 'inverse', settle: 'BTC' });

/** 线性永续的行情面前缀；上游不认它。 */
export const LINEAR_PREFIX = `${LINEAR_MARKET}:`;

/** Binance 自己的 COIN-M 写法：`BASEUSD_PERP` 或 `BASEUSD_YYMMDD`。 */
const INVERSE_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/** 是不是线性永续的行情面写法（大小写不敏感：URL 里的手写字符串不该落到别的市场）。 */
export function isPerpTicker(ticker: string): boolean {
  return ticker.trim().toUpperCase().startsWith(LINEAR_PREFIX.toUpperCase());
}

/** 行情面 ticker → 上游 symbol。没有前缀时原样返回。 */
export function stripPerpPrefix(ticker: string): string {
  const value = ticker.trim();
  return isPerpTicker(value) ? value.slice(LINEAR_PREFIX.length) : value;
}

/** 是不是 COIN-M 的 Binance 原生写法。 */
export function isInverseTicker(ticker: string): boolean {
  return INVERSE_SYMBOL.test(ticker.trim().toUpperCase());
}

/** 现货：不含线性前缀，也不匹配币本位写法。 */
export function isSpotTicker(ticker: string): boolean {
  return !isPerpTicker(ticker) && !isInverseTicker(ticker);
}

/**
 * ticker → 市场键。
 *
 * 永续的两种写法优先；其余归现货（现货是「其余全部」，不是「猜」）。
 * @param ticker - 行情面 ticker（可能带线性前缀）。
 * @returns 规范市场键。
 */
export function marketOfTicker(ticker: string): MarketKey {
  if (isPerpTicker(ticker)) return LINEAR_MARKET;
  if (isInverseTicker(ticker)) return INVERSE_MARKET;
  return SPOT_MARKET;
}

/**
 * 一次读的市场：先看 family/contract（核心反投影时按匹配到的市场填），
 * 再由 ticker 纠正 —— 两者冲突时以 ticker 的线性前缀为准。
 */
export function marketOfSeries(series: {
  readonly family: string;
  readonly contract?: { readonly margin?: string };
  readonly symbol: string;
}): MarketKey {
  if (series.contract?.margin === 'inverse') return INVERSE_MARKET;
  const byTicker = marketOfTicker(series.symbol);
  if (byTicker !== SPOT_MARKET) return byTicker;
  return series.family === 'perp' ? LINEAR_MARKET : SPOT_MARKET;
}
