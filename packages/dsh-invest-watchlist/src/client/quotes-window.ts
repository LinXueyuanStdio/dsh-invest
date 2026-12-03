/**
 * 可见窗口归一：可见行 → 带 market 提示的行；可见列 → 字段并集；旧核心 → 旧订阅面。
 *
 * 纯函数，surface 只负责把 grid 报的行 id、文档里的 membership 与当前可见列传进来。
 *
 * @module dsh-invest-watchlist/client/quotes-window
 */

import type { InvestWorkbenchServiceLike, QuotesDeltaFrame, WatchlistItem } from 'dsh-invest/client/service';
import type { ResolvedColumn } from './columns.ts';
import { quoteKeyOf } from './query.ts';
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
  const marketById = new Map<string, string>();
  const tickerById = new Map<string, string>();
  const venueById = new Map<string, string>();
  for (const item of items) {
    const id = quoteKeyOf(item);
    if (!marketById.has(id) && item.market !== undefined) marketById.set(id, item.market);
    if (!tickerById.has(id) && item.ticker !== undefined) tickerById.set(id, item.ticker);
    if (!venueById.has(id) && item.provider !== undefined) venueById.set(id, item.provider);
  }
  return { rows: quotesRowsOf(visibleIds, marketById, tickerById, venueById), fields: quotesFieldsOf(columns) };
}

/**
 * 可见列声明的字段并集（去重、排序）。
 * @param columns - 当前**可见**列。
 * @returns 字段 id。
 */
export function quotesFieldsOf(columns: readonly ResolvedColumn[]): string[] {
  return [...new Set(columns.flatMap((column) => column.contribution.data ?? []))].sort();
}

/**
 * 只映射 grid 报来的 id（保序、去重），避免每次滚动重扫整份 membership。
 * @param visibleIds - 可见 instrumentId。
 * @param marketById - 预先建好的 instrumentId → market 提示。
 * @returns 订阅行。
 */
export function quotesRowsOf(
  visibleIds: readonly string[],
  marketById: ReadonlyMap<string, string>,
  tickerById?: ReadonlyMap<string, string>,
  venueById?: ReadonlyMap<string, string>,
): WatchlistRowKey[] {
  const rows: WatchlistRowKey[] = [];
  const seen = new Set<string>();
  for (const id of visibleIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const market = marketById.get(id);
    const ticker = tickerById?.get(id);
    const venue = venueById?.get(id);
    rows.push({
      id,
      ...(venue === undefined ? {} : { venue }),
      ...(ticker === undefined ? {} : { ticker }),
      ...(market === undefined ? {} : { market }),
    });
  }
  return rows;
}

/**
 * 核心面 → 自选 store 的推送面。新面优先；旧面只传 ids，字段被丢弃。
 * @param face - `ctx.invest.quotes`；缺席时 undefined。
 * @returns store 用的订阅面。
 */
export function quotesStreamOf(
  face: QuotesFace | undefined,
  features?: readonly string[],
): WatchlistQuotesStream | undefined {
  if (face === undefined) return undefined;
  const subscribeRows = face.subscribeRows;
  const delta = features?.includes('tableDelta') === true;
  if (typeof subscribeRows === 'function' && (features === undefined || features.includes('quoteFields'))) {
    return {
      subscribe(window, onQuotes, onError, onStatus, onDelta) {
        return subscribeRows.call(face, {
          ...window,
          ...(delta ? { delta: true } : {}),
        }, {
          onQuotes,
          ...(onDelta === undefined || !delta
            ? {}
            : { onQuotesDelta: (next: QuotesDeltaFrame) => onDelta(next) }),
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
