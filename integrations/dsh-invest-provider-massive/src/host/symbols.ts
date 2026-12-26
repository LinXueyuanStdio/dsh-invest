/** Massive 各类 venue 的标的语法。 */

/**
 * 美股：上游的裸代码（`AAPL` / `BRK.B` / `BRK-A`）。
 * 不接受带冒号的写法 —— 那是别的资产类别的前缀。
 */
const STOCK = /^[A-Z][A-Z0-9.-]{0,11}$/;
/** 指数：`I:SPX`、`I:A1BSC`。 */
const INDEX = /^I:[A-Z0-9][A-Z0-9._-]{0,40}$/;
/** 外汇：`C:EURUSD`（三位基础币 + 三位计价币）。 */
const FX = /^C:[A-Z]{6}$/;
/** 加密：`X:BTCUSD`。 */
const CRYPTO = /^X:[A-Z0-9][A-Z0-9._-]{1,40}$/;
/** 期货合约：`GCZ6`、`0AF002`。 */
const FUTURES = /^[A-Z0-9][A-Z0-9._-]{1,19}$/;

/** 美股代码（大写）。 */
export function massiveStockSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  return STOCK.test(ticker) ? ticker : undefined;
}

/** 指数代码（大写，带 `I:` 前缀）。 */
export function massiveIndexSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  return INDEX.test(ticker) ? ticker : undefined;
}

/** 外汇代码（大写，带 `C:` 前缀）。 */
export function massiveFxSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  return FX.test(ticker) ? ticker : undefined;
}

/** 加密代码（大写，带 `X:` 前缀）。 */
export function massiveCryptoSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  return CRYPTO.test(ticker) ? ticker : undefined;
}

/** 期货合约代码（大写）。 */
export function massiveFuturesSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  return FUTURES.test(ticker) ? ticker : undefined;
}

export function massiveStockAccepts(ticker: string): boolean {
  return massiveStockSymbolOf(ticker) !== undefined;
}

export function massiveIndexAccepts(ticker: string): boolean {
  return massiveIndexSymbolOf(ticker) !== undefined;
}

export function massiveFxAccepts(ticker: string): boolean {
  return massiveFxSymbolOf(ticker) !== undefined;
}

export function massiveCryptoAccepts(ticker: string): boolean {
  return massiveCryptoSymbolOf(ticker) !== undefined;
}

export function massiveFuturesAccepts(ticker: string): boolean {
  return massiveFuturesSymbolOf(ticker) !== undefined;
}

/** OCC 紧凑合约代码。行权价为八位千分之一美元，到期日必须存在。 */
export function massiveOptionSymbolOf(raw: string): string | undefined {
  const ticker = raw.trim().toUpperCase();
  const date = /^O:[A-Z][A-Z0-9.-]{0,5}(\d{2})(\d{2})(\d{2})[CP]\d{8}$/.exec(ticker);
  if (!date) return undefined;
  const iso = `20${date[1]}-${date[2]}-${date[3]}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(iso) ? ticker : undefined;
}

/** 行情、报价和推送共用同一套源侧代码和市场身份。 */
export const instruments = {
  stock: { symbol: massiveStockSymbolOf, bucket: 'stocks', market: 'stock', plane: 'stock:us', feed: 'stocks' },
  index: { symbol: massiveIndexSymbolOf, bucket: 'indices', market: 'stock', plane: 'index:us', feed: 'indices' },
  fx: { symbol: massiveFxSymbolOf, bucket: 'currencies', market: 'fx', plane: 'fx:global', feed: 'forex' },
  crypto: { symbol: massiveCryptoSymbolOf, bucket: 'currencies', market: 'spot', plane: 'crypto:spot', feed: 'crypto' },
  futures: { symbol: massiveFuturesSymbolOf, bucket: 'futures', market: 'stock', plane: 'future:us', feed: 'futures' },
  option: { symbol: massiveOptionSymbolOf, bucket: 'options', market: 'stock', plane: 'option:us', feed: 'options' },
} as const;

export type MassiveInstrumentKind = keyof typeof instruments;
