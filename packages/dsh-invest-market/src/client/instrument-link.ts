/**
 * 行情页 → 标的详情的身份映射。
 *
 * 行情页拿到的是「指数 id / 榜单行」，详情页要的是 `venue:ticker`。这一层只做
 * 映射，不发请求、不判断能不能打开 —— 打开动作由核心的 `instrumentDetail` 决定。
 *
 * @module dsh-invest-market/client/instrument-link
 */

import type { GlobalAssetId, IndexId } from './market-data.ts';

/** 四个 A 股指数的腾讯 ticker（与 `tencent:index-quotes` 的载荷一致）。 */
export const INDEX_TICKERS: Readonly<Record<IndexId, string>> = {
  sse: 'sh000001',
  szse: 'sz399001',
  chinext: 'sz399006',
  star50: 'sh000680',
};

/** 全球资产里唯一能在 A 股详情页打开的（其余市场没有对应 venue）。 */
export const GLOBAL_INDEX_TICKER: Partial<Record<GlobalAssetId, string>> = {
  sse: 'sh000001',
};

/**
 * 指数 ticker → 6 位指数代码。
 *
 * 只认显式市场前缀：`sh000001` 与 `sz399001` 的前缀是身份的一部分，裸 6 位里
 * `000001` 既可能是上证指数也可能是平安银行 —— 猜错会把指数页画成个股。
 * @param instrumentId - `venue:ticker` 或裸 ticker。
 * @returns 6 位代码；不是沪深指数时 undefined。
 */
export function indexCodeOfInstrument(instrumentId: string): string | undefined {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(':');
  const venue = at >= 0 ? text.slice(0, at) : '';
  const ticker = at >= 0 ? text.slice(at + 1) : text;
  if (venue === 'eastmoney.index' && /^\d{6}$/.test(ticker)) return ticker;
  if (/^sh0\d{5}$/.test(ticker)) return ticker.slice(2);
  if (/^sz399\d{3}$/.test(ticker)) return ticker.slice(2);
  return undefined;
}

/**
 * 板块详情 target → `BK` 代码。
 * @param instrumentId - `venue:ticker` 或裸 ticker。
 * @returns `BK` 开头 4 位数字；不是板块时 undefined。
 */
export function boardCodeOfInstrument(instrumentId: string): string | undefined {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(':');
  const venue = at >= 0 ? text.slice(0, at) : '';
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  if (venue === 'eastmoney.board' && /^BK\d{4}$/.test(ticker)) return ticker;
  return undefined;
}

/**
 * 成分股代码 → 腾讯 ticker。
 * @param code - 6 位证券代码。
 * @param market - 东财的 `f13`（1 沪 / 0 深）。
 * @returns `sh600519` / `sz000001` 一类。
 */
export function tencentTickerOfConstituent(code: string, market: number | undefined): string {
  if (market === 1) return `sh${code}`;
  if (market === 0) return `sz${code}`;
  return code.startsWith('6') ? `sh${code}` : `sz${code}`;
}
