/**
 * 自选行 → 图表 symbol。
 *
 * 自选条目存的 `instrumentId` 已经是图表认的写法；这里只 trim，不拆段、不改写。
 * 图表侧的 provider 解析在 `applySymbol` 里只做一次。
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
  return value === '' ? undefined : value;
}
