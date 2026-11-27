/**
 * 一条「可见行 × 可见列字段」的订阅。
 *
 * 首帧用 `QuoteService.readRows` 出全量快照；之后能推的分组持 ticker（帧按字段合并），
 * 其余按 `refreshSec` 轮询；所有来源合并成一份行状态，按 `refreshSec` 节流成**全量快照**
 * （不是 patch —— broker 的 `last` 对迟到者补的必须是完整一帧）。
 *
 * @module dsh-invest/host/quotes/subscription
 */

import type { QuoteFacet, StreamFacet } from '../../shared/invest/manifest.ts';
import { marketOfKey } from '../../shared/invest/identity.ts';
import { BASE_QUOTE_FIELDS, type QuoteReadRow } from '../../shared/invest/quote.ts';
import type { StreamRequest, StreamTicker } from '../../shared/invest/stream.ts';
import type { WatchlistQuote } from '../../shared/watchlist.ts';
import type { InvestHub } from '../invest/hub/index.ts';
import type { QuoteService } from './service.ts';
import { tickerCellsOf, type TickerField } from './ticker-aggregator.ts';

/** 订阅的构造参数。 */
export interface QuotesSubscriptionOptions {
  readonly rows: readonly QuoteReadRow[];
  readonly fields: readonly string[];
  readonly refreshSec: number;
  readonly workspace?: string;
  readonly facetOf: (venue: string) => QuoteFacet | undefined;
  readonly streamOf: (venue: string) => StreamFacet | undefined;
  readonly hub: Pick<InvestHub, 'subscribe'>;
  readonly quoteService: Pick<QuoteService, 'readRows'>;
  readonly marketOf?: (venue: string, ticker: string) => string | undefined;
  readonly schedule: (fn: () => void, ms: number) => () => void;
  readonly now?: () => number;
  readonly emit: (frame: { quotes: readonly WatchlistQuote[] }, meta: { asOf: number }) => void;
  readonly status?: (state: 'live' | 'retrying' | 'down') => void;
  readonly error: (code: string, message: string) => void;
}

/** 订阅句柄。 */
export interface QuotesSubscription {
  stop(): void;
  readonly mode: 'stream' | 'poll';
  readonly intervalMs: number;
}

/** ticker 帧能覆盖的字段 id。 */
const TICKER_FIELD_IDS: ReadonlySet<string> = new Set([
  'price', 'prev-close', 'pct', 'chg', 'open', 'high', 'low', 'volume', 'amount',
]);

interface Group {
  readonly venue: string;
  readonly market?: string;
  readonly rows: readonly QuoteReadRow[];
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function venueOf(id: string): string | undefined {
  const at = id.indexOf(':');
  return at <= 0 ? undefined : id.slice(0, at);
}

function tickerOf(id: string): string {
  return id.slice(id.indexOf(':') + 1);
}

/** 按 venue + market 分组；行按 id 去重。 */
function groupRows(
  rows: readonly QuoteReadRow[],
  marketOf?: (venue: string, ticker: string) => string | undefined,
): Group[] {
  const seen = new Set<string>();
  const groups = new Map<string, { venue: string; market?: string; rows: QuoteReadRow[] }>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const venue = venueOf(row.id);
    if (venue === undefined) continue;
    const market = row.market ?? marketOf?.(venue, tickerOf(row.id));
    const key = `${venue}\u0000${market ?? ''}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { venue, ...(market === undefined ? {} : { market }), rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()];
}

function supportedFields(fields: readonly string[], declared: readonly string[] | undefined): string[] {
  const allowed = new Set<string>([...BASE_QUOTE_FIELDS, ...(declared ?? [])]);
  return fields.filter((field) => allowed.has(field));
}

/** Hub 的帧可能带 `{ payload }` 信封。 */
function payloadOf(frame: unknown): unknown {
  return typeof frame === 'object' && frame !== null && 'payload' in frame
    ? (frame as { readonly payload?: unknown }).payload
    : frame;
}

function sameQuote(a: WatchlistQuote, b: WatchlistQuote): boolean {
  return a.price === b.price
    && a.prevClose === b.prevClose
    && a.pct === b.pct
    && a.chg === b.chg
    && a.amount === b.amount
    && a.volume === b.volume
    && a.asOf === b.asOf
    && JSON.stringify(a.cells ?? {}) === JSON.stringify(b.cells ?? {});
}

/** 从一帧 ticker 建首条 quote；没有价格时 undefined。 */
function quoteOfTicker(id: string, cells: Partial<Record<TickerField, number>>, timestamp: number, now: number): WatchlistQuote | undefined {
  const price = cells.price;
  if (price === undefined) return undefined;
  const prevClose = cells.prevClose
    ?? (cells.pct !== undefined && cells.pct !== -100 ? price / (1 + cells.pct / 100) : price);
  const pct = cells.pct ?? (prevClose === 0 ? 0 : ((price - prevClose) / prevClose) * 100);
  const chg = cells.chg ?? price - prevClose;
  const extras: Record<string, number> = {};
  for (const key of ['open', 'high', 'low'] as const) {
    const value = cells[key];
    if (value !== undefined) extras[key] = value;
  }
  return {
    instrumentId: id as WatchlistQuote['instrumentId'],
    price,
    prevClose,
    pct,
    chg,
    ...(cells.amount === undefined ? {} : { amount: cells.amount }),
    ...(cells.volume === undefined ? {} : { volume: cells.volume }),
    ...(cells.open === undefined ? {} : { open: cells.open }),
    ...(cells.high === undefined ? {} : { high: cells.high }),
    ...(cells.low === undefined ? {} : { low: cells.low }),
    ...(Object.keys(extras).length === 0 ? {} : { cells: extras }),
    providerId: venueOf(id) ?? '',
    asOf: timestamp,
    fetchedAt: now,
    stale: false,
  };
}

/** 把一帧 ticker 的字段并进已有 quote。 */
function mergeTicker(quote: WatchlistQuote, cells: Partial<Record<TickerField, number>>, timestamp: number, now: number): WatchlistQuote {
  const extras: Record<string, number | string> = { ...quote.cells };
  for (const key of ['open', 'high', 'low'] as const) {
    const value = cells[key];
    if (value !== undefined) extras[key] = value;
  }
  return {
    ...quote,
    ...(cells.price === undefined ? {} : { price: cells.price }),
    ...(cells.prevClose === undefined ? {} : { prevClose: cells.prevClose }),
    ...(cells.pct === undefined ? {} : { pct: cells.pct }),
    ...(cells.chg === undefined ? {} : { chg: cells.chg }),
    ...(cells.amount === undefined ? {} : { amount: cells.amount }),
    ...(cells.volume === undefined ? {} : { volume: cells.volume }),
    ...(cells.open === undefined ? {} : { open: cells.open }),
    ...(cells.high === undefined ? {} : { high: cells.high }),
    ...(cells.low === undefined ? {} : { low: cells.low }),
    ...(Object.keys(extras).length === 0 ? {} : { cells: extras }),
    asOf: timestamp,
    fetchedAt: now,
    stale: false,
  };
}

/**
 * 造一条订阅。
 * @param options - 行、字段、上游与回调。
 * @returns 句柄；`stop()` 后不再发帧。
 */
export function createQuotesSubscription(options: QuotesSubscriptionOptions): QuotesSubscription {
  const now = options.now ?? Date.now;
  const intervalMs = options.refreshSec * 1_000;
  const fields = [...new Set(options.fields)].sort();
  const groups = groupRows(options.rows, options.marketOf);
  const states = new Map<string, WatchlistQuote>();
  const cleanups = new Set<() => void>();
  let stopped = false;
  let dirty = false;
  let emitTimer: (() => void) | undefined;
  let lastEmitAt = 0;

  const stopTimer = (): void => {
    emitTimer?.();
    emitTimer = undefined;
  };

  const emitNow = (): void => {
    if (stopped || states.size === 0) return;
    lastEmitAt = now();
    dirty = false;
    options.emit({ quotes: [...states.values()] }, { asOf: now() });
  };

  const scheduleEmit = (): void => {
    if (stopped || !dirty || emitTimer !== undefined) return;
    const wait = Math.max(0, lastEmitAt + intervalMs - now());
    emitTimer = options.schedule(() => {
      emitTimer = undefined;
      if (!dirty) return;
      emitNow();
    }, wait);
  };

  const markChanged = (): void => {
    dirty = true;
    scheduleEmit();
  };

  const merge = (quotes: readonly WatchlistQuote[]): boolean => {
    let changed = false;
    for (const quote of quotes) {
      const id = String(quote.instrumentId);
      const prev = states.get(id);
      if (prev === undefined || !sameQuote(prev, quote)) {
        states.set(id, quote);
        changed = true;
      }
    }
    return changed;
  };

  const readGroup = async (group: Group, supported: readonly string[]) => {
    const result = await options.quoteService.readRows(group.rows, {
      fields: supported,
      ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
    });
    if (stopped) return false;
    if (!result.ok) {
      options.error('upstream-error', result.message);
      return false;
    }
    return merge(result.quotes);
  };

  const startPoll = (group: Group, supported: readonly string[]): void => {
    let cancel: (() => void) | undefined;
    const tick = async (): Promise<void> => {
      cancel = undefined;
      if (stopped) return;
      const changed = await readGroup(group, supported);
      if (stopped) return;
      if (changed) markChanged();
      cancel = options.schedule(() => { void tick(); }, intervalMs);
      cleanups.add(cancel);
    };
    cancel = options.schedule(() => { void tick(); }, intervalMs);
    cleanups.add(cancel);
  };

  const startTicker = async (group: Group, row: QuoteReadRow, supported: readonly string[]): Promise<void> => {
    const ticker = tickerOf(row.id);
    const market = row.market ?? options.marketOf?.(group.venue, ticker);
    const parsed = market === undefined ? undefined : marketOfKey(market);
    const request: StreamRequest = {
      ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
      series: {
        venue: group.venue,
        family: parsed?.family ?? 'spot',
        symbol: ticker,
        timeframe: '1m',
        ...(parsed?.contract === undefined ? {} : { contract: parsed.contract }),
      },
      channel: 'ticker',
    };
    try {
      const handle = await options.hub.subscribe(group.venue, request, {
        push(payload) {
          if (stopped) return true;
          const frame = payloadOf(payload) as StreamTicker;
          if (typeof frame !== 'object' || frame === null) return true;
          const cells = tickerCellsOf(frame);
          const prev = states.get(row.id);
          const next = prev === undefined
            ? quoteOfTicker(row.id, cells, frame.timestamp, now())
            : mergeTicker(prev, cells, frame.timestamp, now());
          if (next !== undefined && (prev === undefined || !sameQuote(prev, next))) {
            states.set(row.id, next);
            markChanged();
          }
          return true;
        },
        status(state) {
          if (!stopped) options.status?.(state);
        },
        error(failure) {
          if (!stopped) options.error(failure.code, failure.message);
        },
      });
      if (stopped) {
        handle.stop();
        return;
      }
      cleanups.add(() => { handle.stop(); });
    } catch (error) {
      if (stopped) return;
      const facet = options.facetOf(group.venue);
      if (facet !== undefined) {
        startPollOnce(group, supported);
        return;
      }
      options.error('upstream-error', messageOf(error));
    }
  };

  const polling = new Set<string>();
  const startPollOnce = (group: Group, supported: readonly string[]): void => {
    const key = `${group.venue}\u0000${group.market ?? ''}`;
    if (polling.has(key)) return;
    polling.add(key);
    startPoll(group, supported);
  };

  const start = (group: Group): void => {
    const facet = options.facetOf(group.venue);
    const supported = supportedFields(fields, facet?.caps.fields);
    const ticker = options.streamOf(group.venue)?.caps.channels.includes('ticker') === true;
    const pushable = ticker && (facet === undefined || supported.every((field) => TICKER_FIELD_IDS.has(field)));
    if (pushable) {
      for (const row of group.rows) void startTicker(group, row, supported);
      return;
    }
    startPollOnce(group, supported);
  };

  const run = async (): Promise<void> => {
    try {
      const seed = await options.quoteService.readRows(options.rows, {
        fields,
        ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
      });
      if (stopped) return;
      if (seed.ok) {
        merge(seed.quotes);
        emitNow();
      } else {
        options.error('upstream-error', seed.message);
      }
    } catch (error) {
      if (!stopped) options.error('upstream-error', messageOf(error));
    }
    for (const group of groups) {
      if (stopped) return;
      start(group);
    }
  };
  void run();

  const mode: 'stream' | 'poll' = groups.some((group) => {
    const facet = options.facetOf(group.venue);
    const supported = supportedFields(fields, facet?.caps.fields);
    return options.streamOf(group.venue)?.caps.channels.includes('ticker') === true
      && (facet === undefined || supported.every((field) => TICKER_FIELD_IDS.has(field)));
  }) ? 'stream' : 'poll';

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      stopTimer();
      for (const cleanup of [...cleanups]) {
        try {
          cleanup();
        } catch {
          // 一个清理失败不能带走其余上游。
        }
      }
      cleanups.clear();
      states.clear();
    },
    mode,
    intervalMs,
  };
}
