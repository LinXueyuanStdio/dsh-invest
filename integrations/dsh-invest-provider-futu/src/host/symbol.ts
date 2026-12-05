import { parseInstrument } from 'dsh-invest/identity';
/** 标的写法：`700.HK` / `AAPL.US` / `600519.SH` / `000001.SZ` → 市场号 + 代码。 */

export type FutuMarket = 'HK' | 'US' | 'SH' | 'SZ';

/** QotMarket 枚举（Qot_Common.proto）。 */
export const MARKET_CODE: Readonly<Record<FutuMarket, number>> = { HK: 1, US: 11, SH: 21, SZ: 22 };

export interface FutuSymbol {
  readonly market: FutuMarket;
  readonly marketCode: number;
  readonly code: string;
}

const PATTERN = /^([A-Z0-9][A-Z0-9.-]{0,19})\.(HK|US|SH|SZ)$/;

export function futuSymbolOf(raw: string): FutuSymbol | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const body = (parseInstrument(trimmed)?.symbol ?? trimmed).trim().toUpperCase();
  const match = PATTERN.exec(body);
  if (match === null) return undefined;
  const market = match[2] as FutuMarket;
  return { market, marketCode: MARKET_CODE[market], code: match[1]! };
}

export function futuAccepts(ticker: string): boolean {
  return futuSymbolOf(ticker) !== undefined;
}
