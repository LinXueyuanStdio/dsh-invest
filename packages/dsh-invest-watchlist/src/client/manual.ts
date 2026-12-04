/**
 * 手动输入的一行 → `venue:ticker`。
 *
 * 只认 `/sources` 声明的交易所：`venue:ticker` 里的 venue 段必须先由源的 id 或
 * aliases 认领（大小写不敏感），解析结果是**源的规范 id** 加原样大写的 ticker。
 *
 * 客户端没有「裸 A 股默认走 tencent」这类缺省映射：没有前缀时它无法知道用户想要的
 * 是哪个源，猜一个没注册的交易所会得到一行永远没有价格的标的，比拒绝更坏。
 * 源还没回来时返回 `sources-unavailable`，界面显示可重试的空态，而不是先收下再挂空。
 *
 * @module dsh-invest-watchlist/client/manual
 */

import { indexVenues, resolveVenue, type SourceVenue } from './source-prefix.ts';

/** venue 段的形状；与核心 `CUSTOM_ID` 同一套规则(这里不 import 核心的运行期代码)。 */
const VENUE = /^[a-z][a-z0-9_-]{0,23}$/;

/** ticker 的合法字符:与 TradingView 导入保持一致,排除空格与第二个冒号。 */
const TICKER = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** 手动输入的解析结论。 */
export type ManualParse =
  | {
    readonly ok: true;
    readonly instrumentId: string;
    /** 规范源 id(解析结果,不是用户输入的原样)。 */
    readonly venue: string;
    /** 源侧 ticker(大写)。 */
    readonly ticker: string;
  }
  /** 拿不到 `/sources`，无法确认交易所。 */
  | { readonly ok: false; readonly reason: 'sources-unavailable' }
  /** 形状不对（空、缺冒号、ticker 非法……）。 */
  | { readonly ok: false; readonly reason: 'bad-format' }
  /** venue 段合法但没有任何源用 id/alias 认领它。 */
  | { readonly ok: false; readonly reason: 'unknown-venue'; readonly venue: string };

/**
 * 把输入折成 instrumentId。
 * @param raw - 用户输入的一行。
 * @param venues - 当前 `/sources` 的 id/aliases；唯一的前缀真源。
 * @returns 解析结论（永不抛错）。
 */
export function parseManualInstrument(raw: string, venues?: readonly SourceVenue[]): ManualParse {
  const text = raw.trim();
  if (text === '') return { ok: false, reason: 'bad-format' };
  if (venues === undefined) return { ok: false, reason: 'sources-unavailable' };

  const colon = text.indexOf(':');
  if (colon < 0) return { ok: false, reason: 'bad-format' };

  const venue = text.slice(0, colon).trim().toLowerCase();
  const ticker = text.slice(colon + 1).trim().toUpperCase();
  // 第二个冒号会让 `venue:ticker` 的身份再次分叉,直接拒绝。
  if (ticker.includes(':')) return { ok: false, reason: 'bad-format' };
  if (!VENUE.test(venue) || !TICKER.test(ticker)) return { ok: false, reason: 'bad-format' };

  const resolved = resolveVenue(indexVenues(venues), venue, ticker);
  if (resolved === undefined) return { ok: false, reason: 'unknown-venue', venue };
  return { ok: true, instrumentId: `${resolved}:${ticker}`, venue: resolved, ticker };
}
