/**
 * Vela 只回传字符串；结构化身份只在这里补一次。
 *
 * @module dsh-invest/shared/invest/vela-symbol
 */

import type { ChartInstrument } from '../document.ts';
import { parseInstrumentRef } from './identity.ts';

/**
 * Vela 串 → 结构化标的。
 * @param symbol - `VENUE[:MARKET]:TICKER`。
 * @param declared - 已知市场键；原生 provider:ticker 使用空表保留完整 ticker。
 * @returns 结构化标的；写法不认识时 undefined。
 */
export function instrumentOfVelaSymbol(symbol: string, declared?: readonly string[]): ChartInstrument | undefined {
  const parts = parseInstrumentRef(symbol, declared);
  return parts === undefined
    ? undefined
    : {
      venue: parts.venue,
      ...(parts.market === undefined ? {} : { market: parts.market }),
      ticker: parts.ticker,
    };
}

/**
 * Vela 串 → 源侧 ticker。
 * @param symbol - Vela 串。
 * @param declared - 该项目声明的市场键。
 * @returns ticker；认不出时保留去掉首尾空白的原串。
 */
export function tickerOfVelaSymbol(symbol: string, declared?: readonly string[]): string {
  return (parseInstrumentRef(symbol, declared)?.ticker ?? symbol).trim();
}

/**
 * Vela 串 → 详情入口目标。
 * @param symbol - Vela 串。
 * @returns 结构化目标；认不出 venue 时只保留 ticker。
 */
export function detailTargetOfVelaSymbol(symbol: string): {
  readonly ticker: string;
  readonly venue?: string;
  readonly market?: string;
} {
  const text = symbol.trim();
  const parts = parseInstrumentRef(text);
  return parts === undefined
    ? { ticker: text }
    : {
      venue: parts.venue,
      ticker: parts.ticker,
      ...(parts.market === undefined ? {} : { market: parts.market }),
    };
}
