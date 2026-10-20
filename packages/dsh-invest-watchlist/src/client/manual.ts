/**
 * 手动输入的一行 → `venue:ticker`。
 *
 * 「添加标的」的目录只有 crypto,所以 A 股/其它源靠用户手写。这里只做两件确定的
 * 事:
 *
 *  1. `venue:ticker` 原样保留(venue 小写、ticker 大写),不替用户猜交易所;
 *  2. 裸 A 股代码(`600519` / `sh600519`)默认走 `tencent` —— 这是 v1 唯一的内置
 *     A 股约定,写在输入框的 placeholder 里。
 *
 * 猜一个没注册的交易所会得到一行永远没有价格的标的,比拒绝更坏。
 *
 * @module dsh-invest-watchlist/client/manual
 */

/** venue 的形状;与核心 `CUSTOM_ID` 同一套规则(这里不 import 核心的运行期代码)。 */
const VENUE = /^[a-z][a-z0-9_-]{0,23}$/;

/** ticker 的合法字符:与 TradingView 导入保持一致,排除空格与第二个冒号。 */
const TICKER = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** 裸 A 股代码(含显式交易所前缀)。 */
const A_SHARE = /^(?:(?:sh|sz|bj))?\d{6}$/i;

/**
 * 把输入折成 instrumentId。
 * @param raw - 用户输入的一行。
 * @returns `venue:ticker`;形状不认时 undefined。
 */
export function manualInstrumentOf(raw: string): string | undefined {
  const text = raw.trim();
  if (text === '') return undefined;

  const colon = text.indexOf(':');
  if (colon >= 0) {
    const venue = text.slice(0, colon).trim().toLowerCase();
    const ticker = text.slice(colon + 1).trim().toUpperCase();
    // 第二个冒号会让 `venue:ticker` 的身份再次分叉,直接拒绝。
    if (ticker.includes(':')) return undefined;
    if (!VENUE.test(venue) || !TICKER.test(ticker)) return undefined;
    return `${venue}:${ticker}`;
  }

  if (A_SHARE.test(text)) return `tencent:${text.toUpperCase()}`;
  return undefined;
}
