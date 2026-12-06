/**
 * 自选行 → 图表 symbol。
 *
 * 串由条目自己的 venue/ticker(/market) 拼出(`instrumentSymbolOf`);这里只 trim,
 * 不拆段、不改写。图表侧的 provider 解析在 `applySymbol` 里只做一次。
 *
 * @module dsh-invest-watchlist/client/symbol
 */

/**
 * 拼好的标的串 → 图表 symbol。
 * @param symbol - `<venue>[:<market>]:<ticker>`。
 * @returns 图表 symbol；空串时 undefined。
 */
export function chartSymbolOf(symbol: string): string | undefined {
  const value = symbol.trim();
  return value === '' ? undefined : value;
}
