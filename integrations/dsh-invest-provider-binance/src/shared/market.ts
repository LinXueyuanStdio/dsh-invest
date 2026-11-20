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

/** DAPI 的原生合约符号（已经带 `_PERP` / `_YYMMDD` 时原样保留）。 */
const DAPI_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/**
 * 交易面的标的 → DAPI 合约符号。
 *
 * ccxt 的 binancecoinm 用 `BTC/USD:BTC`（永续）与 `BTC/USD:BTC-250328`（交割）；
 * DAPI 用 `BTCUSD_PERP` / `BTCUSD_250328`。已经写好的 DAPI 符号原样返回，
 * 调用方不必判断当前是哪一种。
 * @param instrumentId - 交易面标的（ccxt 形式）或 DAPI 符号。
 * @returns 上游 `dapi` 认的符号；认不出时尽力拼一个（可能是空串）。
 */
export function binanceCoinmSymbol(instrumentId: string): string {
  const stripped = instrumentId.replace(/^[A-Za-z0-9_-]+:/, '').trim().toUpperCase();
  if (stripped === '') return '';
  if (DAPI_SYMBOL.test(stripped)) return stripped;
  const [pair = '', settle = ''] = stripped.split(':');
  const compact = pair.replace(/[/_-]/g, '');
  if (compact === '') return stripped;
  const [, expiry] = settle.split('-');
  return expiry === undefined || expiry === '' ? `${compact}_PERP` : `${compact}_${expiry}`;
}

/**
 * DAPI 合约符号 → 交易面的标的。
 *
 * 与 ccxt 的 binancecoinm 约定一致（结算币是基础币）：`BTCUSD_PERP` → `BTC/USD:BTC`。
 * 认不出的符号原样返回，不编一个看似合理的 base/quote。
 * @param symbol - `dapi` 的合约符号。
 * @returns 交易面标的。
 */
export function binanceCoinmInstrument(symbol: string): string {
  const match = /^(.*)USD(?:_(PERP|\d{6}))?$/.exec(symbol.toUpperCase());
  const base = match?.[1] ?? '';
  if (base === '') return symbol;
  const expiry = match?.[2];
  return `${base}/USD:${base}${expiry === undefined || expiry === 'PERP' ? '' : `-${expiry}`}`;
}

/**
 * 报价资产。长的在前：`FDUSD` 必须先于 `USD`，否则会切错币种。
 *
 * 只用于把连写 ticker（`BTCUSDT`）拆成 `BASE/QUOTE`；拆不出来就返回 undefined，
 * 不猜一个默认计价币。
 */
const QUOTE_ASSETS = [
  'FDUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'DAI',
  'BTC', 'ETH', 'BNB',
  'EUR', 'TRY', 'BRL', 'ARS', 'ZAR', 'GBP', 'AUD', 'JPY', 'RUB', 'UAH', 'NGN',
  'PLN', 'RON', 'MXN', 'CZK', 'IDRT', 'BIDR', 'USD',
] as const;

const QUOTES_BY_LENGTH = [...QUOTE_ASSETS].sort((left, right) => right.length - left.length);

/**
 * 行情面 ticker → **交易面**的 instrumentId。
 *
 * 这是两个不同的命名空间：行情面用 Binance 原生写法（`BTCUSDT`、
 * `linear-usdt:BTCUSDT`、`BTCUSD_PERP`），交易面用 `BASE/QUOTE`（现货与 USDⓈ-M）
 * 或 ccxt 的 `BASE/QUOTE:SETTLE`（反向永续 —— 结算币与计价币不同，形式必须能
 * 自证）。执行器的 `binanceSymbol()` / `binanceCoinmSymbol()` 两端都认，所以图表
 * 可以直接把它交给下单。
 * @param ticker - 行情面 ticker（可带 venue 段或 `linear-usdt:` 市场键前缀）。
 * @returns 交易面 instrumentId；拆不出 base/quote 时 undefined。
 */
export function tradingInstrumentOf(ticker: string): string | undefined {
  const raw = ticker.trim();
  if (raw === '') return undefined;
  const upper = raw.toUpperCase();
  if (isInverseTicker(upper)) return binanceCoinmInstrument(upper);
  const symbol = (isPerpTicker(upper) ? stripPerpPrefix(raw) : raw.replace(/^[A-Za-z0-9_.-]+:/, ''))
    .trim()
    .toUpperCase();
  if (symbol === '') return undefined;
  if (symbol.includes('/')) return symbol;
  const quote = QUOTES_BY_LENGTH.find((one) => symbol.length > one.length && symbol.endsWith(one));
  if (quote === undefined) return undefined;
  return `${symbol.slice(0, symbol.length - quote.length)}/${quote}`;
}
