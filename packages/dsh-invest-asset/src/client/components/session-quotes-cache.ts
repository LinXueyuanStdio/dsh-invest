/**
 * 会话面板持仓行的慢字段行情快照缓存。
 *
 * 持仓行的价格走 mux 订阅；开高低/spark 来自一次 `/watchlist/quotes` 慢字段读取。
 * 宿主重建面板会让这笔读取重来，但同一批持仓在 30s 内的慢字段没有理由重算。
 * 读取失败（空 Map）不缓存；命中时仍是同一份结构化报价。
 *
 * @module dsh-invest-asset/client/components/session-quotes-cache
 */

import { instrumentRefKey } from 'dsh-invest/identity';
import type { WatchlistQuote } from 'dsh-invest/client/service';

/** 与 `usePositionQuotes` 提交给慢字段读取的结构化标的形状一致。 */
export interface CachedQuoteRow {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
}

const TTL_MS = 30_000;
const MAX_ENTRIES = 8;

interface Entry {
  readonly at: number;
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
}

const entries = new Map<string, Entry>();

function keyOf(rows: readonly CachedQuoteRow[]): string {
  return rows.map((row) => instrumentRefKey(row)).sort().join('\u0000');
}

/**
 * 取一份仍新鲜的慢字段快照。
 * @param rows - 当前持仓标的。
 * @returns 按标的关键索引的报价；没有缓存或过期时 undefined。
 */
export function peekCachedSymbolQuotes(rows: readonly CachedQuoteRow[]): ReadonlyMap<string, WatchlistQuote> | undefined {
  if (rows.length === 0) return undefined;
  const entry = entries.get(keyOf(rows));
  if (entry === undefined) return undefined;
  if (Date.now() - entry.at >= TTL_MS) {
    entries.delete(keyOf(rows));
    return undefined;
  }
  return entry.quotes;
}

/**
 * 记住一次慢字段快照；空结果不缓存。
 * @param rows - 本次请求的持仓标的。
 * @param quotes - 成功读到的报价。
 */
export function rememberCachedSymbolQuotes(rows: readonly CachedQuoteRow[], quotes: ReadonlyMap<string, WatchlistQuote>): void {
  if (rows.length === 0 || quotes.size === 0) return;
  const key = keyOf(rows);
  entries.delete(key);
  entries.set(key, { at: Date.now(), quotes });
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** 清空缓存（测试收尾与插件卸载用）。 */
export function disposeSessionQuotesCache(): void {
  entries.clear();
}
