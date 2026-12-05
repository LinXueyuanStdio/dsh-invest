/**
 * ccxt 的 unified symbol 与交易面 instrumentId 的互转。
 *
 * 只在这一个文件里剥 venue 前缀：永续的 unified symbol 本身带冒号
 * （`BTC/USDC:USDC`），按第一个冒号切会把结算币当成标的。
 *
 * @module dsh-invest-provider-ccxt/shared/symbols
 */

/**
 * 交易面 instrumentId → ccxt 的 unified symbol。
 *
 * 只剥**venue 前缀**（`CCXT.COINBASE:BTC/USDT`）；裸 instrumentId（持仓/订单里
 * 常见的 `BTC/USDC:USDC`）原样返回。
 * @param instrumentId - 交易面标的串（可带 venue 段）。
 * @returns unified symbol。
 */
export function unifiedSymbolOf(instrumentId: string): string {
  const text = instrumentId.trim();
  const prefix = /^[A-Za-z0-9_.-]+:(?=[A-Za-z0-9]+\/)/.exec(text);
  return prefix === null ? text : text.slice(prefix[0].length);
}
