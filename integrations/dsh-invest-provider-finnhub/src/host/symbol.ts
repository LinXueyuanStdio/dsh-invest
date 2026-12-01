/** 美股符号：剥 `FINNHUB:` 前缀，统一大写。 */

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

export function finnhubSymbolOf(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const colon = trimmed.indexOf(':');
  const body = (colon < 0 ? trimmed : trimmed.slice(colon + 1)).trim().toUpperCase();
  return SYMBOL.test(body) ? body : undefined;
}

export function finnhubAccepts(ticker: string): boolean {
  return finnhubSymbolOf(ticker) !== undefined;
}
