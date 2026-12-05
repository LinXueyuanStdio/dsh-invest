import { parseInstrument } from 'dsh-invest/identity';
/** 美股符号：剥 `ALPACA:` 前缀并统一大写。 */

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

export function alpacaSymbolOf(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const body = (parseInstrument(trimmed)?.symbol ?? trimmed).trim().toUpperCase();
  return SYMBOL.test(body) ? body : undefined;
}

export function alpacaAccepts(ticker: string): boolean {
  return alpacaSymbolOf(ticker) !== undefined;
}
