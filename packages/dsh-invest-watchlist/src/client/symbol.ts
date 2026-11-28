/**
 * 自选行 → 图表 symbol。
 *
 * 只把 venue 段折成大写：ticker 段里可能还有市场键与结算段
 * （`BINANCE:linear-usdt:BTC/USDT:USDT`），拆开再拼会把它们丢掉。
 *
 * @module dsh-invest-watchlist/client/symbol
 */

/**
 * 自选条目的 instrumentId → 图表 symbol。
 * @param instrumentId - `<venue>[:<market>]:<ticker>`。
 * @returns 图表 symbol；没有 venue 或 ticker 时 undefined。
 */
export function chartSymbolOf(instrumentId: string): string | undefined {
  const value = instrumentId.trim();
  const at = value.indexOf(':');
  if (at <= 0 || at === value.length - 1) return undefined;
  return `${value.slice(0, at).toUpperCase()}:${value.slice(at + 1)}`;
}
