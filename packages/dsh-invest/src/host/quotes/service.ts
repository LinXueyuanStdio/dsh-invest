/**
 * 通用批量报价服务：按 venue 选 QuoteFacet，缺批量的 id 交给 ticker 聚合。
 *
 * 这里不依赖 watchlist 文档/scope；`quotes` kind、HTTP 路由、其他消费者都只是调用它。
 *
 * @module dsh-invest/host/quotes/service
 */

import type { EgressPort, QuoteFacet } from '../../shared/invest/manifest.ts';
import type { QuoteBatch, QuoteRow } from '../../shared/invest/quote.ts';
import type { WatchlistQuote, WatchlistQuoteResult } from '../../shared/watchlist.ts';
import type { TickerAggregator, TickerTarget } from './ticker-aggregator.ts';
import { targetOf } from './ticker-aggregator.ts';

/** 构造参数。 */
export interface QuoteServiceOptions {
  /** 按 venue 取批量报价切面。 */
  readonly facetOf: (venue: string) => QuoteFacet | undefined;
  readonly aggregator: TickerAggregator;
  /** 按工作区取 provider 出站端口；批量 facet 需要。 */
  readonly portFor: (workspace?: string) => Promise<EgressPort>;
  /** 按 venue/ticker 解析规范 marketKey；批量缓存按 venue+market 分组。 */
  readonly marketOf?: (venue: string, ticker: string) => string | undefined;
  readonly now?: () => number;
  /** 批量快照缓存上限；缺省 5s，实际取 max(它, refreshSec)。 */
  readonly cacheTtlMs?: number;
}

/** 一次读取的选项。 */
export interface QuoteReadOptions {
  readonly workspace?: string;
  readonly refreshSec?: number;
}

/** 报价面。 */
export interface QuoteService {
  read(ids: readonly string[], options?: QuoteReadOptions): Promise<WatchlistQuoteResult>;
}

interface Cached {
  readonly rows: readonly QuoteRow[];
  readonly at: number;
}

/**
 * 批量 facet 的失败是不是「上游暂时不可用」。
 *
 * 只看 provider 自己标的码(`upstream-error` / `rate-limited`);没有码的异常
 * 仍按老路子回退 —— 那可能是这个切面本身不支持批量,换个源还真能出价。
 * @param error - facet 抛出的异常。
 * @returns 暂时性失败时为 true。
 */
function isTransientFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'upstream-error' || code === 'rate-limited';
}

function venueOf(id: string): string | undefined {
  const at = id.indexOf(':');
  return at <= 0 ? undefined : id.slice(0, at);
}

function quoteOf(row: QuoteRow, now: number): WatchlistQuote {
  const prevClose = row.prevClose
    ?? (row.pct !== undefined && row.pct !== -100 ? row.price / (1 + row.pct / 100) : row.price);
  const pct = row.pct ?? (prevClose === 0 ? 0 : ((row.price - prevClose) / prevClose) * 100);
  const chg = row.chg ?? row.price - prevClose;
  return {
    instrumentId: row.instrumentId as WatchlistQuote['instrumentId'],
    price: row.price,
    prevClose,
    pct,
    chg,
    ...(row.amount === undefined ? {} : { amount: row.amount }),
    ...(row.volume === undefined ? {} : { volume: row.volume }),
    providerId: venueOf(row.instrumentId) ?? '',
    asOf: row.timestamp,
    fetchedAt: now,
    stale: false,
  } as WatchlistQuote;
}

/**
 * 造批量报价服务。
 * @param options - facet 查找、ticker 聚合、端口与时钟。
 * @returns 报价面。
 */
export function createQuoteService(options: QuoteServiceOptions): QuoteService {
  const now = options.now ?? Date.now;
  const cache = new Map<string, Cached>();
  const cacheTtlMs = options.cacheTtlMs ?? 5_000;

  return {
    async read(ids, readOptions = {}) {
      if (ids.length === 0) return { ok: true, quotes: [] };
      const workspace = readOptions.workspace;
      const ttl = Math.max(cacheTtlMs, (readOptions.refreshSec ?? 5) * 1_000);
      const rows: QuoteRow[] = [];
      const pending = new Set(ids);
      /** 本轮 facet 已证明上游不可用的 id:后面不再逐只票读 bar。 */
      const noFallback = new Set<string>();

      for (const group of groupBy(ids, options.marketOf)) {
        const { venue, market, ids: venueIds } = group;
        const facet = options.facetOf(venue);
        if (facet !== undefined) {
          const cacheKey = `${workspace ?? ''}\u0000${venue}\u0000${market ?? ''}`;
          const cached = cache.get(cacheKey);
          if (cached !== undefined && now() - cached.at <= ttl) {
            apply(cached.rows, venueIds, rows, pending);
          } else {
            try {
              const port = await options.portFor(workspace);
              const batch = await facet.quote(venueIds, port);
              cache.set(cacheKey, { rows: batch.rows, at: now() });
              apply(batch.rows, venueIds, rows, pending);
              for (const id of batch.missing ?? []) pending.add(id);
            } catch (error) {
              /*
               * 上游不可用时**不再逐只票兜底**:兜底是 N 次 bar 读(日线 + 分钟线),
               * 而 facet 刚挂在同一批上游上,回退链只会把 1 个请求放大成 2N 个。
               * `missing`(结构上没覆盖)仍然兜底 —— 那是「这个源本来就没有」,
               * 与「这个源现在连不上」不是一回事。
               */
              if (isTransientFailure(error)) {
                for (const id of venueIds) noFallback.add(id);
              }
            }
          }
        }
      }

      if (pending.size > 0) {
        try {
          const fallback = await options.aggregator.read([...pending], {
            ...(workspace === undefined ? {} : { workspace }),
            ...(noFallback.size === 0 ? {} : { barsFallback: (id: string) => !noFallback.has(id) }),
          });
          for (const row of fallback.rows) {
            if (!pending.has(row.instrumentId)) continue;
            rows.push(row);
            pending.delete(row.instrumentId);
          }
        } catch {
          // 聚合失败：剩下的 id 留空。
        }
      }

      if (rows.length === 0) {
        return { ok: false, code: 'quote-failed', message: '所有报价源都没有返回这批标的' };
      }
      return { ok: true, quotes: rows.map((row) => quoteOf(row, now())) };
    },
  };
}

function groupBy(
  ids: readonly string[],
  marketOf?: (venue: string, ticker: string) => string | undefined,
): Array<{ venue: string; market?: string; ids: string[] }> {
  const groups = new Map<string, { venue: string; market?: string; ids: string[] }>();
  for (const id of ids) {
    const venue = venueOf(id);
    if (venue === undefined) continue;
    const ticker = id.slice(id.indexOf(':') + 1);
    const market = marketOf?.(venue, ticker);
    const key = `${venue}\u0000${market ?? ''}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { venue, ...(market === undefined ? {} : { market }), ids: [id] });
    else group.ids.push(id);
  }
  return [...groups.values()];
}

function apply(rows: readonly QuoteRow[], wanted: readonly string[], out: QuoteRow[], pending: Set<string>): void {
  const byId = new Map(rows.map((row) => [row.instrumentId, row]));
  for (const id of wanted) {
    const row = byId.get(id);
    if (row === undefined) continue;
    out.push(row);
    pending.delete(id);
  }
}

export type { QuoteBatch, QuoteFacet, QuoteRow, TickerAggregator, TickerTarget };
