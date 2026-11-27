/**
 * 可见窗口归一：可见行 → 带 market 提示的行；可见列 → 字段并集；旧核心 → 旧订阅面。
 *
 * 纯函数，surface 只负责把 grid 报的行 id、文档里的 membership 与当前可见列传进来。
 *
 * @module dsh-invest-watchlist/client/quotes-window
 */

import type { InvestWorkbenchServiceLike, WatchlistItem } from 'dsh-invest/client/service';
import type { ResolvedColumn } from './columns.ts';
import type { WatchlistQuotesStream, WatchlistRowKey } from './store.ts';

type QuotesFace = NonNullable<InvestWorkbenchServiceLike['quotes']>;

/** 一次订阅的可见窗口。 */
export interface WatchlistQuotesWindow {
  readonly rows: readonly WatchlistRowKey[];
  readonly fields: readonly string[];
}

/**
 * 可见行 + 可见列 → 订阅窗口。
 * @param items - 文档里的 membership（取 market 提示与顺序）。
 * @param visibleIds - grid 报来的可见 instrumentId。
 * @param columns - 当前**可见**列。
 * @returns 行（去重、保序）与字段（去重、排序）。
 */
export function quotesWindowOf(
  items: readonly WatchlistItem[],
  visibleIds: readonly string[],
  columns: readonly ResolvedColumn[],
): WatchlistQuotesWindow {
  const byId = new Map<string, WatchlistItem>();
  for (const item of items) {
    const id = String(item.instrumentId);
    if (!byId.has(id)) byId.set(id, item);
  }
  const rows: WatchlistRowKey[] = [];
  const seen = new Set<string>();
  for (const id of visibleIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const market = byId.get(id)?.market;
    rows.push(market === undefined ? { id } : { id, market });
  }
  const fields = [...new Set(columns.flatMap((column) => column.contribution.data ?? []))].sort();
  return { rows, fields };
}

/**
 * 核心面 → 自选 store 的推送面。新面优先；旧面只传 ids，字段被丢弃。
 * @param face - `ctx.invest.quotes`；缺席时 undefined。
 * @returns store 用的订阅面。
 */
export function quotesStreamOf(face: QuotesFace | undefined): WatchlistQuotesStream | undefined {
  if (face === undefined) return undefined;
  const subscribeRows = face.subscribeRows;
  if (typeof subscribeRows === 'function') {
    return {
      subscribe(window, onQuotes, onError, onStatus) {
        return subscribeRows.call(face, window, {
          onQuotes,
          ...(onError === undefined ? {} : { onError: (code: string, message: string) => onError({ code, message }) }),
          ...(onStatus === undefined ? {} : { onStatus }),
        });
      },
    };
  }
  return {
    subscribe(window, onQuotes, onError, onStatus) {
      return face.subscribe(
        window.rows.map((row) => row.id),
        { refreshSec: window.refreshSec },
        onQuotes,
        onError === undefined ? undefined : (code: string, message: string) => onError({ code, message }),
        onStatus,
      );
    },
  };
}
