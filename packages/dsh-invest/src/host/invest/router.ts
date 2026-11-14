/**
 * M2 Router：把一次 `catalog` / `history` 查询折成**一个开放信封**。
 *
 * 三件事:
 *  1. 用 {@link InvestDirectory} 选源（不碰网络）；
 *  2. 用 `HostFeed` 取数（缓存、单飞、代理都还在它里面）；
 *  3. 把所有失败折成数据面的封闭码表 —— `bad-args` / `not-covered` /
 *     `rate-limited` / `upstream-error` / `cancelled`。`stale` 是载荷标记，
 *     不是错误。
 *
 * HTTP 层只做查询串解析与状态码映射（`routes.ts`）；这一层不碰 `req/res`。
 *
 * @module dsh-invest/host/invest/router
 */

import type { VenueSymbol } from '../feed/index.ts';
import { FeedError, type FeedBar, type HostFeed, type VenueTicker } from '../feed/index.ts';
import { describeError } from '../../shared/errors.ts';
import type { InvestDirectory } from './directory.ts';
import { parseInstrument } from '../../shared/invest/identity.ts';
import { velaTimeframe, type Timeframe } from '../../shared/invest/timeframe.ts';

/** 数据面封闭码表；`stale` 不在其中。 */
export type DataErrorCode =
  | 'bad-args'
  | 'not-covered'
  | 'rate-limited'
  | 'upstream-error'
  | 'cancelled';

/** 一个开放信封：成功带数据与 `asOf`，失败带码与一句话。 */
export type DataResult<T> =
  | { readonly ok: true; readonly data: T; readonly asOf: number; readonly stale?: true }
  | { readonly ok: false; readonly code: DataErrorCode; readonly message: string };

/** 一次历史读取。 */
export interface HistoryRequest {
  /** `VENUE:TICKER` 或裸 ticker。 */
  readonly instrument: string;
  /** 契约层周期（`'1d'` / `'1w'` / `'1M'` / `'60m'` …）。 */
  readonly timeframe: string;
  readonly from?: number;
  readonly to?: number;
  readonly limit?: number;
  /** 常规/扩展时段；缺省 regular。 */
  readonly session?: 'regular' | 'extended';
}

/** 历史结果。 */
export interface HistoryData {
  readonly venue: string;
  readonly bars: readonly FeedBar[];
}

/** 一次报价读取。 */
export interface QuoteRequest {
  /** `VENUE:TICKER` 或裸 ticker。 */
  readonly instrument: string;
}

/** 报价结果。 */
export interface QuoteData {
  readonly venue: string;
  readonly ticker: VenueTicker;
}

/** 一次目录读取。 */
export interface CatalogRequest {
  /** 只读这一个 venue；缺省合并所有能枚举的源。 */
  readonly venue?: string;
  /** 市场过滤；M2 的旧 `Venue` 没有市场轴，先原样带着。 */
  readonly market?: string;
}

/** 一个 venue 的目录读取失败（不阻塞其它 venue）。 */
export interface CatalogFailure {
  readonly venue: string;
  readonly code: DataErrorCode;
  readonly message: string;
}

/** 目录结果：用到的 venue + 按 ticker 去重后的行 + 被降级的 venue。 */
export interface CatalogData {
  readonly venues: readonly string[];
  readonly rows: readonly VenueSymbol[];
  readonly failures?: readonly CatalogFailure[];
}

/** Router 面。 */
export interface InvestRouter {
  history(q: HistoryRequest): Promise<DataResult<HistoryData>>;
  catalog(q?: CatalogRequest): Promise<DataResult<CatalogData>>;
  quote(q: QuoteRequest): Promise<DataResult<QuoteData>>;
}

/** 构造参数。 */
export interface InvestRouterOptions {
  readonly directory: InvestDirectory;
  readonly feed: HostFeed;
}

/** 一个失败信封。 */
function fail<T>(code: DataErrorCode, message: string): DataResult<T> {
  return { ok: false, code, message };
}

/**
 * 造一个 Router。
 * @param options - 合并目录与行情缓存。
 * @returns Router 面。
 */
export function createInvestRouter(options: InvestRouterOptions): InvestRouter {
  const { directory, feed } = options;

  return {
    async history(q) {
      const vela = velaTimeframe(q.timeframe as Timeframe);
      if (vela === undefined) {
        return fail('bad-args', `周期 ${q.timeframe} 没有 Vela 写法（tick / 1q / 1y 不在 M2 范围）`);
      }
      const parsed = parseInstrument(q.instrument);
      const ticker = parsed?.symbol ?? q.instrument.trim();
      const resolution = directory.resolveHistory(q.instrument, vela);
      if (resolution.kind === 'no-venue') {
        return fail('not-covered', `没有覆盖 ${q.instrument} 的 venue`);
      }
      if (resolution.kind === 'no-timeframe') {
        return fail('not-covered', `venue ${resolution.venue.id} 不支持周期 ${q.timeframe}`);
      }
      try {
        const result = await feed.bars({
          venue: resolution.venue.id,
          ticker,
          timeframe: vela,
          ...(q.from === undefined ? {} : { from: q.from }),
          ...(q.to === undefined ? {} : { to: q.to }),
          ...(q.limit === undefined ? {} : { limit: q.limit }),
          ...(q.session === undefined ? {} : { session: q.session }),
        });
        return {
          ok: true,
          data: { venue: resolution.venue.id, bars: result.bars },
          asOf: result.asOf,
          ...(result.stale === true ? { stale: true as const } : {}),
        };
      } catch (error) {
        if (error instanceof FeedError) return fail(error.code, error.message);
        if (error instanceof Error && error.name === 'AbortError') {
          return fail('cancelled', `读取 ${q.instrument} 被取消`);
        }
        return fail('upstream-error', describeError(error));
      }
    },

    async quote(q) {
      const resolution = directory.resolveQuote(q.instrument);
      if (resolution.kind === 'no-venue') {
        return fail('not-covered', `没有覆盖 ${q.instrument} 的 venue`);
      }
      if (feed.tickers === undefined) {
        return fail('not-covered', `venue ${resolution.venue.id} 没有快照能力`);
      }
      const parsed = parseInstrument(q.instrument);
      const symbol = parsed?.symbol ?? q.instrument.trim();
      try {
        const snapshot = await feed.tickers(resolution.venue.id);
        const ticker = snapshot.tickers.find((one) => one.ticker === symbol);
        if (ticker === undefined) {
          return fail('not-covered', `${resolution.venue.id} 的快照里没有 ${symbol}`);
        }
        return { ok: true, data: { venue: resolution.venue.id, ticker }, asOf: snapshot.asOf };
      } catch (error) {
        if (error instanceof FeedError) return fail(error.code, error.message);
        if (error instanceof Error && error.name === 'AbortError') {
          return fail('cancelled', `读取 ${q.instrument} 的报价被取消`);
        }
        return fail('upstream-error', describeError(error));
      }
    },

    async catalog(q = {}) {
      const venues = directory.resolveCatalog(q.venue, q.market?.trim());
      if (venues.length === 0) {
        return fail('not-covered', q.venue === undefined
          ? '没有能枚举标的的 venue'
          : `venue ${q.venue} 不存在或不能枚举标的`);
      }
      const market = q.market?.trim();
      const used: string[] = [];
      const seen = new Set<string>();
      const rows: VenueSymbol[] = [];
      const failures: CatalogFailure[] = [];
      for (const venue of venues) {
        try {
          const result = await feed.symbols(venue.id);
          const covered = market === undefined
            ? result.symbols
            : result.symbols.filter((row) => row.market === market);
          if (market !== undefined && covered.length === 0) continue;
          used.push(venue.id);
          for (const row of covered) {
            if (seen.has(row.ticker)) continue;
            seen.add(row.ticker);
            rows.push(row);
          }
        } catch (error) {
          /*
           * 一个源坏了只降级那一个（I-08）：目录是「能搜到什么」的答案，
           * 让一个源的 502 把整次搜索结果变成错误，会把本来能用的源一起藏起来。
           */
          if (error instanceof Error && error.name === 'AbortError') {
            return fail('cancelled', `读取 ${venue.id} 的标的目录被取消`);
          }
          failures.push({
            venue: venue.id,
            code: error instanceof FeedError ? error.code : 'upstream-error',
            message: describeError(error),
          });
        }
      }
      if (used.length === 0 && failures.length > 0) {
        const first = failures[0]!;
        return fail(first.code, first.message);
      }
      if (market !== undefined && rows.length === 0) {
        return fail('not-covered', `没有 venue 覆盖市场 '${market}'`);
      }
      return {
        ok: true,
        data: { venues: used, rows, ...(failures.length === 0 ? {} : { failures }) },
        asOf: Date.now(),
      };
    },
  };
}
