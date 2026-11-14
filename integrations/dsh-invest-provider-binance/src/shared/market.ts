/**
 * 合并身份之后的 ticker 语法。
 *
 * 现货与 USDⓈ-M 永续在 Binance 用同一套 symbol（`BTCUSDT`），单看 ticker 分不出来；
 * 而旧 `Venue.bars` 只有 ticker、没有市场轴，所以行情面必须让两者在**写法上**互斥：
 * 线性永续统一加 `.P` 后缀，调用 Binance futures API 前再摘掉。COIN-M 本来就有
 * 自己的写法（`BTCUSD_PERP` / `BTCUSD_250926`），直接用。
 *
 * 现货因此是「其余全部」——这是唯一能保证 `BTCUSDT`、`BTCUSDT.P`、`BTCUSD_PERP`
 * 各命中一个市场的分法（0 个匹配会变成 not-covered，多个匹配会被核心判成 bad-args）。
 *
 * @module dsh-invest-provider-binance/shared/market
 */

import type { MarketKey } from 'dsh-invest';

/** 现货市场键。 */
export const SPOT_MARKET = 'spot';

/** 线性 USDⓈ-M 永续市场键（`perp` + `linear/USDT`）。 */
export const LINEAR_MARKET = 'linear-usdt';

/** 反向 COIN-M 永续市场键（`perp` + `inverse/BTC`）。 */
export const INVERSE_MARKET = 'inverse-btc';

/** 线性永续的行情面后缀；上游不认它。 */
export const PERP_SUFFIX = '.P';

/** Binance 自己的 COIN-M 写法：`BASEUSD_PERP` 或 `BASEUSD_YYMMDD`。 */
const INVERSE_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/** 是不是线性永续的行情面写法（大小写不敏感：URL 里的手写字符串不该因此落到别的市场）。 */
export function isPerpTicker(ticker: string): boolean {
  const value = ticker.trim();
  return value.length > PERP_SUFFIX.length && value.toUpperCase().endsWith(PERP_SUFFIX);
}

/** 行情面 ticker → 上游 symbol。没有后缀时原样返回。 */
export function stripPerpSuffix(ticker: string): string {
  const value = ticker.trim();
  return isPerpTicker(value) ? value.slice(0, -PERP_SUFFIX.length) : value;
}

/** 是不是 COIN-M 的 Binance 原生写法。 */
export function isInverseTicker(ticker: string): boolean {
  return INVERSE_SYMBOL.test(ticker.trim().toUpperCase());
}

/** 现货：不含 `.P`，也不匹配币本位写法。 */
export function isSpotTicker(ticker: string): boolean {
  return !isPerpTicker(ticker) && !isInverseTicker(ticker);
}

/**
 * ticker → 市场键。
 *
 * 永续的两种写法优先；其余归现货（现货是「其余全部」，不是「猜」）。
 * @param ticker - 行情面 ticker（可能带 `.P`）。
 * @returns 规范市场键。
 */
export function marketOfTicker(ticker: string): MarketKey {
  if (isPerpTicker(ticker)) return LINEAR_MARKET;
  if (isInverseTicker(ticker)) return INVERSE_MARKET;
  return SPOT_MARKET;
}

/**
 * 一次读的市场：先看 family/contract（核心反投影时按匹配到的市场填），
 * 再由 ticker 纠正 —— 两者冲突时以 ticker 的永续写法为准。
 *
 * 这条优先级是为 stream 留的：客户端订阅只带 venue 级 `marketType`，`.P` 是它
 * 唯一能表达「这是 USDⓈ-M」的信号。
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
