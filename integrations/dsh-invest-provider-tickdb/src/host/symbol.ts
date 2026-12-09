/** TickDB A 股：`600519.SH` / `000001.SZ` / `920186.BJ`。 */
export const A_SHARE_SYMBOL = /^(?:[03468]\d{5}|92\d{4})\.(?:SH|SZ|BJ)$/u;

export function isAShare(ticker: string): boolean {
  return A_SHARE_SYMBOL.test(ticker);
}
