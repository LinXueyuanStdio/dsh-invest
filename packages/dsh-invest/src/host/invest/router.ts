/**
 * M3 Router：把一次目录/历史/报价读取折成**一个开放信封**，并为读路径留下
 * 唯一的 single-flight 与命中计数。
 *
 * 三件事:
 *  1. 用 {@link InvestDirectory} 选源（不碰网络）；
 *  2. 用 `HostFeed` 取数（湖/缓存/上游的分层仍在它里面，Router 只读它的 `sources`）；
 *  3. 把所有失败折成数据面的封闭码表 —— `bad-args` / `not-covered` /
 *     `rate-limited` / `upstream-error` / `cancelled`。`stale` 是载荷标记，
 *     不是错误。
 *
 * 单飞在这里、也**只在这里**：键是规范化后的 `(venue, ticker, timeframe, from,
 * to, limit, session)`，值是那次读的 Promise。`HostFeed` 内部仍有自己的缓存与
 * 单飞（它按工作区/设置重建，生命周期与 Router 不同），但「同一个查询此刻打了
 * 几次上游」这个问题从此只有一处能回答 —— {@link RouterStats}。
 *
 * HTTP 层只做查询串解析与状态码映射（`routes.ts`）；这一层不碰 `req/res`。
 *
 * @module dsh-invest/host/invest/router
 */

import type {
  FeedBar,
  FeedResult,
  FeedSources,
  HostFeed,
  Venue,
  VenueTicker,
  VenueSymbol,
} from '../feed/index.ts';
import { DEFAULT_LIMIT, FeedError, MAX_LIMIT, timeframeMs } from '../feed/index.ts';
import { barGaps, type BarGap } from '../feed/gaps.ts';
import { describeError } from '../../shared/errors.ts';
import { createFlightLedger } from '../feed/flight.ts';
import type { InvestDirectory } from './directory.ts';
import {
  parseInstrument,
  type ContractSpec,
  type MarketFamily,
  type MarketKey,
  type SeriesKey,
} from '../../shared/invest/identity.ts';
import type { TopicSink } from './hub/topics.ts';
import type { InvestHub } from './hub/index.ts';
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

/**
 * 一次序列读取：与 {@link HistoryRequest} 同形，但返回值带**来源**与**缺口**。
 *
 * 分开而不是给 HistoryRequest 加字段：`/router/history` 的响应形状是既有契约，
 * 而 `query()` 的调用方（回测、Agent 动作、未来的 Remote 流）需要的恰是那两个
 * 额外的答案。
 */
export interface SeriesQuery {
  /** `VENUE:TICKER`。 */
  readonly instrument: string;
  /** 契约层周期，如 `'1d'`。 */
  readonly timeframe: string;
  readonly from?: number;
  readonly to?: number;
  readonly limit?: number;
  readonly session?: 'regular' | 'extended';
}

/** 这段数据实际由哪层给出；混合就 mixed。 */
export type DataFrameSource = 'cold' | 'hot' | 'upstream' | 'mixed' | 'unknown';

/** 一次序列读取的结果。 */
export interface DataFrame {
  readonly venue: string;
  readonly ticker: string;
  readonly timeframe: Timeframe;
  readonly bars: readonly FeedBar[];
  /** 这段数据实际由哪层给出；混合就 mixed。 */
  readonly source: DataFrameSource;
  readonly stale?: true;
  /** `[from,to]` 内按周期步长算出的空洞（数据真的缺了，不是「来自别的层」）。 */
  readonly gaps?: readonly BarGap[];
}

/** 一次冷段覆盖查询。 */
export interface CoverageRequest {
  readonly instrument: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
}

/** 冷段覆盖：`bars` 是湖里这个区间的根数；`gaps` 是湖没覆盖到的区间。 */
export interface CoverageData {
  readonly complete: boolean;
  readonly bars: number;
  readonly gaps: readonly BarGap[];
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

/**
 * Router 的命中计数（`/health` 的 `router` 段）。
 *
 * 三个层次按「这次读有没有用到它」各加一：一次 `mixed` 读会同时给两层 +
 * 1，所以三项之和不等于请求数 —— 这里要回答的是「每层被用了多少次」，不是
 * 「请求被分成了几类」。
 */
export interface RouterStats {
  hitLake: number;
  hitCache: number;
  upstream: number;
  /** 并发合并掉的请求数（真正落到上游/湖的只有一次）。 */
  singleFlight: number;
  /** 数据面失败按封闭码表计数；`stale` 不是错误，不进这里。 */
  errors: Record<DataErrorCode, number>;
}

/** 造一份可共享的计数对象（装配侧把它同时交给 Router 与 `/health`）。 */
export function createRouterStats(): RouterStats {
  return {
    hitLake: 0,
    hitCache: 0,
    upstream: 0,
    singleFlight: 0,
    errors: { 'bad-args': 0, 'not-covered': 0, 'rate-limited': 0, 'upstream-error': 0, cancelled: 0 },
  };
}

/** 一条订阅的句柄。 */
export interface OpenData {
  stop(): void;
}

/** Router 面。 */
export interface InvestRouter {
  history(q: HistoryRequest): Promise<DataResult<HistoryData>>;
  catalog(q?: CatalogRequest): Promise<DataResult<CatalogData>>;
  quote(q: QuoteRequest): Promise<DataResult<QuoteData>>;
  /** 读一段序列；来源与缺口显式返回。 */
  query(q: SeriesQuery): Promise<DataResult<DataFrame>>;
  /** 冷段（湖）覆盖；不触发上游。 */
  coverage(q: CoverageRequest): Promise<DataResult<CoverageData>>;
  /** 走 Hub 订阅 bars；`signal` 取消即停。 */
  open(q: { readonly instrument: string; readonly timeframe: string }, sink: TopicSink<unknown>, signal?: AbortSignal): Promise<DataResult<OpenData>>;
  /** 命中计数的快照。 */
  stats(): RouterStats;
}

/** 构造参数。 */
export interface InvestRouterOptions {
  readonly directory: InvestDirectory;
  readonly feed: HostFeed;
  /** Hub 的订阅面；缺席时 `open()` 回 `not-covered`（这个部署没有推送）。 */
  readonly hub?: Pick<InvestHub, 'subscribe'>;
  /** 时钟（缺口计算要判断「未来还没到」）；缺省 `Date.now`。 */
  readonly now?: () => number;
  /** 装配侧共享的计数对象；不给时 Router 自己维护一份。 */
  readonly stats?: RouterStats;
}

/** 一个失败信封。 */
function fail<T>(code: DataErrorCode, message: string): DataResult<T> {
  return { ok: false, code, message };
}

/** 选源结果：venue 对象（open 要用它的 caps）与已翻译的周期。 */
interface ResolvedSeries {
  readonly venue: Venue;
  readonly ticker: string;
  /** 显式市场（旧 venue id 迁移时由别名带出）；缺省由 ticker 唯一匹配。 */
  readonly market?: MarketKey;
  readonly timeframe: Timeframe;
  /** Vela 写法；`timeframeMs` 只认它（`'1d'` 会被当成 60 分钟）。 */
  readonly vela: string;
}

function resolveSeriesOf(
  directory: InvestDirectory,
  instrument: string,
  timeframe: string,
): { ok: true; value: ResolvedSeries } | { ok: false; result: DataResult<never> } {
  const vela = velaTimeframe(timeframe as Timeframe);
  if (vela === undefined) {
    return {
      ok: false,
      result: fail('bad-args', `周期 ${timeframe} 没有 Vela 写法（tick / 1q / 1y 不在 M2 范围）`),
    };
  }
  const identity = directory.resolveInstrument?.(instrument);
  const ticker = identity?.ticker ?? parseInstrument(instrument)?.symbol ?? instrument.trim();
  if (ticker === '') {
    return { ok: false, result: fail('bad-args', 'instrument 不能为空') };
  }
  const resolution = directory.resolveHistory(instrument, vela);
  if (resolution.kind === 'no-venue') {
    return { ok: false, result: fail('not-covered', `没有覆盖 ${instrument} 的 venue`) };
  }
  if (resolution.kind === 'no-timeframe') {
    return {
      ok: false,
      result: fail('not-covered', `venue ${resolution.venue.id} 不支持周期 ${timeframe}`),
    };
  }
  return {
    ok: true,
    value: {
      venue: resolution.venue,
      ticker,
      ...(identity?.market === undefined ? {} : { market: identity.market }),
      timeframe: timeframe as Timeframe,
      vela,
    },
  };
}

/** 参数校验；返回一句话表示哪一条不对。 */
function argsProblem(q: SeriesQuery): string | undefined {
  for (const [name, value] of [['from', q.from], ['to', q.to]] as const) {
    if (value !== undefined && !Number.isFinite(value)) return `${name} 必须是有限数`;
  }
  if (q.from !== undefined && q.to !== undefined && q.from > q.to) return 'from 必须不晚于 to';
  if (q.limit !== undefined && (!Number.isInteger(q.limit) || q.limit < 1)) {
    return 'limit 必须是正整数';
  }
  return undefined;
}

/** 各层计数 → 来源标签。 */
function sourceOf(sources: FeedSources | undefined): DataFrameSource {
  if (sources === undefined) return 'unknown';
  const lake = sources.lake > 0;
  const cache = sources.cache > 0;
  const upstream = sources.upstream > 0;
  const layers = (lake ? 1 : 0) + (cache ? 1 : 0) + (upstream ? 1 : 0);
  if (layers === 0) return 'unknown';
  if (layers > 1) return 'mixed';
  return lake ? 'cold' : cache ? 'hot' : 'upstream';
}

/**
 * 按周期步长算 `[from, to]` 内的缺口。
 *
 * 只在两端都给了、而且 `limit` 没有主动截断时才断言完整性：`limit` 小于区间
 * 期望根数时，返回的头部本来就会被切掉，那不是「缺数据」。未来时段也不算缺口
 * —— 没发生的那几根不是丢了。
 */
function gapsOf(
  resolved: ResolvedSeries,
  q: SeriesQuery,
  bars: readonly FeedBar[],
  at: number,
): readonly BarGap[] | undefined {
  if (q.from === undefined || q.to === undefined) return undefined;
  const end = Math.min(q.to, at);
  if (end < q.from) return undefined;
  const step = timeframeMs(resolved.vela);
  const expected = Math.floor((end - q.from) / step) + 1;
  /*
   * 有效 `limit` 不是调用方写的那个：没给时 HostFeed 用 DEFAULT_LIMIT，给了还要
   * 被 venue 的上限夹紧。两者都小于区间期望根数时，头部是被**截断**了，不是缺了
   * —— 在这里报缺口会把一次正常的历史读说成不完整。
   */
  const capped = Math.min(MAX_LIMIT, resolved.venue.maxLimit > 0 ? resolved.venue.maxLimit : MAX_LIMIT);
  const effective = q.limit === undefined ? Math.min(DEFAULT_LIMIT, capped) : Math.min(q.limit, capped);
  if (effective < expected) return undefined;
  const times = bars
    .map((bar) => bar.time)
    .filter((time) => time >= q.from! && time <= end)
    .sort((left, right) => left - right);
  return barGaps({ from: q.from, to: end }, times, step);
}

/** 规范市场键 → 市场身份（`marketKey` 的读回，语法见 `shared/invest/identity.ts`）。 */
const NON_CONTRACT_FAMILIES: ReadonlySet<string> = new Set([
  'spot', 'margin', 'stock', 'etf', 'fund', 'fx',
]);

function marketOfKey(key: string): { family: MarketFamily; contract?: ContractSpec } | undefined {
  if (NON_CONTRACT_FAMILIES.has(key)) return { family: key as MarketFamily };
  const parts = key.split('-');
  const margin = parts[0];
  if (margin !== 'linear' && margin !== 'inverse') return undefined;
  if (parts.length === 2) {
    return { family: 'perp', contract: { margin, settle: parts[1]! } };
  }
  const expiry = expiryOf(parts[3]);
  if (parts.length === 4 && parts[0] === 'future' && expiry !== undefined) {
    return { family: 'future', contract: { margin, settle: parts[2]!, expiry } };
  }
  if (parts.length === 6 && parts[0] === 'option' && expiry !== undefined) {
    const strike = Number(parts[4]);
    const right = parts[5] === 'C' ? 'call' : parts[5] === 'P' ? 'put' : undefined;
    if (!Number.isFinite(strike) || right === undefined) return undefined;
    return { family: 'option', contract: { margin, settle: parts[2]!, expiry, strike, right } };
  }
  return undefined;
}

/** `YYYYMMDD` → epoch ms（UTC）。 */
function expiryOf(day: string | undefined): number | undefined {
  if (day === undefined || !/^\d{8}$/.test(day)) return undefined;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(4, 6));
  const date = Number(day.slice(6, 8));
  const at = Date.UTC(year, month - 1, date);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * Hub 的 `StreamSpec` 需要 `family/contract`，而旧的 `VENUE:TICKER` 身份没有
 * 市场轴。取投影里声明的**第一个**市场键读回身份；没有 caps 的旧注册项只能按
 * `spot` 兜底（与 `createManifestLive` 同一条退路），绝不按 venue id 猜交易所。
 */
function seriesIdentityOf(venue: Venue, market?: MarketKey): { family: MarketFamily; contract?: ContractSpec } {
  const key = market ?? venue.caps?.stream?.markets?.[0] ?? venue.caps?.history?.markets?.[0];
  const parsed = key === undefined ? undefined : marketOfKey(key);
  return parsed ?? { family: 'spot' };
}

/** 把一次读的错误折成数据面码表。 */
function errorOf<T>(error: unknown, what: string): DataResult<T> {
  if (error instanceof FeedError) return fail(error.code, error.message);
  if (error instanceof Error && error.name === 'AbortError') {
    return fail('cancelled', `读取 ${what} 被取消`);
  }
  return fail('upstream-error', describeError(error));
}

/**
 * 造一个 Router。
 * @param options - 合并目录、行情缓存、可选的 Hub 与计数。
 * @returns Router 面。
 */
export function createInvestRouter(options: InvestRouterOptions): InvestRouter {
  const { directory, feed, hub } = options;
  const now = options.now ?? Date.now;
  const stats = options.stats ?? createRouterStats();
  /** 只有测试替身没有 `feed.fly` 时才用的兜底账本；生产走 HostFeed 那一本。 */
  const fallbackFlights = createFlightLedger();

  const barsOf = (resolved: ResolvedSeries, q: SeriesQuery): Promise<FeedResult> =>
    feed.bars({
      venue: resolved.venue.id,
      ticker: resolved.ticker,
      ...(resolved.market === undefined ? {} : { market: resolved.market }),
      timeframe: resolved.vela,
      ...(q.from === undefined ? {} : { from: q.from }),
      ...(q.to === undefined ? {} : { to: q.to }),
      ...(q.limit === undefined ? {} : { limit: q.limit }),
      session: q.session ?? 'regular',
    });

  const read = async (resolved: ResolvedSeries, q: SeriesQuery): Promise<DataResult<DataFrame>> => {
    try {
      const result = await barsOf(resolved, q);
      const sources = result.sources;
      if (sources !== undefined) {
        if (sources.lake > 0) stats.hitLake += 1;
        if (sources.cache > 0) stats.hitCache += 1;
        if (sources.upstream > 0) stats.upstream += 1;
      }
      if (result.bars.length === 0) {
        return fail(
          'not-covered',
          `${resolved.venue.id}:${resolved.ticker} 在 ${resolved.timeframe} 上没有可用的 bar`,
        );
      }
      const at = now();
      const gaps = gapsOf(resolved, q, result.bars, at);
      const stale = result.stale === true || (gaps !== undefined && gaps.length > 0);
      return {
        ok: true,
        data: {
          venue: resolved.venue.id,
          ticker: resolved.ticker,
          timeframe: resolved.timeframe,
          bars: result.bars,
          source: sourceOf(sources),
          ...(stale ? { stale: true as const } : {}),
          ...(gaps === undefined || gaps.length === 0 ? {} : { gaps }),
        },
        asOf: result.asOf,
        ...(stale ? { stale: true as const } : {}),
      };
    } catch (error) {
      return errorOf(error, resolved.ticker);
    }
  };

  const queryOf = async (q: SeriesQuery): Promise<DataResult<DataFrame>> => {
    const checked = resolveSeriesOf(directory, q.instrument, q.timeframe);
    if (!checked.ok) return checked.result;
    const problem = argsProblem(q);
    if (problem !== undefined) return fail('bad-args', problem);
    const resolved = checked.value;
    // 规范化：缺省 session 与显式 regular 是同一张盘、同一份缓存，必须是同一架飞机。
    const key = [
      resolved.venue.id,
      resolved.ticker,
      resolved.market ?? '',
      resolved.timeframe,
      q.from ?? '',
      q.to ?? '',
      q.limit ?? '',
      q.session ?? 'regular',
    ].join('\u0000');
    /*
     * 单飞并进 HostFeed 的账本：同一窗口可能在 Router、盯盘、自选里各被读一次，
     * 各记一本就等于没去重。`joined` 才是「这次搭了车」的唯一判据。
     */
    const flight = feed.fly?.(`router\u0000${key}`, () => read(resolved, q))
      ?? fallbackFlights.run(`router\u0000${key}`, () => read(resolved, q));
    if (flight.joined) stats.singleFlight += 1;
    return flight.promise;
  };

  const api: InvestRouter = {
    async history(q) {
      /*
       * history 保持 M2 的形状与行为（空数组也是成功、不计数、不进 query 的单飞）：
       * `/router/history` 是图表已经在消费的既有契约，`source/gaps` 属于 query。
       * 相同的参数仍会在 `HostFeed` 里命中同一次上游读，所以这里不重复一层单飞。
       */
      const checked = resolveSeriesOf(directory, q.instrument, q.timeframe);
      if (!checked.ok) return checked.result;
      const resolved = checked.value;
      try {
        const result = await barsOf(resolved, q);
        return {
          ok: true,
          data: { venue: resolved.venue.id, bars: result.bars },
          asOf: result.asOf,
          ...(result.stale === true ? { stale: true as const } : {}),
        };
      } catch (error) {
        return errorOf(error, q.instrument);
      }
    },

    query: queryOf,

    async coverage(q) {
      const checked = resolveSeriesOf(directory, q.instrument, q.timeframe);
      if (!checked.ok) return checked.result;
      if (!Number.isFinite(q.from) || !Number.isFinite(q.to)) {
        return fail('bad-args', 'from 与 to 必填，且必须是有限数');
      }
      if (q.from > q.to) return fail('bad-args', 'from 必须不晚于 to');
      const resolved = checked.value;
      try {
        const reader = feed.coverage;
        if (reader === undefined) {
          // 没有冷段读面 = 冷段覆盖为零。这不是「未知的成功」，也不能假装完整。
          return {
            ok: true,
            data: { complete: false, bars: 0, gaps: [{ from: q.from, to: q.to }] },
            asOf: now(),
          };
        }
        const covered = await reader.call(feed, {
          venue: resolved.venue.id,
          ticker: resolved.ticker,
          ...(resolved.market === undefined ? {} : { market: resolved.market }),
          timeframe: resolved.vela,
          from: q.from,
          to: q.to,
        });
        return { ok: true, data: covered, asOf: now() };
      } catch (error) {
        return errorOf(error, resolved.ticker);
      }
    },

    async open(q, sink, signal) {
      // 写成函数而不是直读：`await` 之后 `signal.aborted` 可能被外部改掉，
      // TS 的控制流收窄只认第一个检查点。
      const aborted = (): boolean => signal?.aborted === true;
      if (aborted()) return fail('cancelled', `订阅 ${q.instrument} 已被取消`);
      const checked = resolveSeriesOf(directory, q.instrument, q.timeframe);
      if (!checked.ok) return checked.result;
      if (hub === undefined) {
        return fail('not-covered', `这个部署没有接 Hub，无法订阅 ${q.instrument}`);
      }
      const resolved = checked.value;
      const series: SeriesKey = {
        venue: resolved.venue.id,
        ...seriesIdentityOf(resolved.venue, resolved.market),
        symbol: resolved.ticker,
        timeframe: resolved.timeframe,
      };
      try {
        const subscription = await hub.subscribe(
          resolved.venue.id,
          { series, channel: 'bars' },
          sink,
        );
        if (aborted()) {
          subscription.stop();
          return fail('cancelled', `订阅 ${q.instrument} 已被取消`);
        }
        let active = true;
        let stop: () => void = () => { /* 先占位，下面的赋值不会晚于任何调用 */ };
        const onAbort = (): void => { stop(); };
        stop = () => {
          if (!active) return;
          active = false;
          signal?.removeEventListener('abort', onAbort);
          subscription.stop();
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        return { ok: true, data: { stop }, asOf: now() };
      } catch (error) {
        return errorOf(error, resolved.ticker);
      }
    },

    stats() {
      return { ...stats };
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

  /**
   * 失败按码表计数后原样返回。
   *
   * 放在公开方法边界而不是每个 `fail()` 调用点：新增一条失败分支时不会因为忘记
   * 计数而让 `/health.errors` 悄悄少一类。`stale` 是载荷标记，不是失败，不在这里。
   */
  const counted = async <T>(work: Promise<DataResult<T>>): Promise<DataResult<T>> => {
    const result = await work;
    if (!result.ok) stats.errors[result.code] = (stats.errors[result.code] ?? 0) + 1;
    return result;
  };

  return {
    history: (q) => counted(api.history(q)),
    catalog: (q) => counted(api.catalog(q)),
    quote: (q) => counted(api.quote(q)),
    query: (q) => counted(api.query(q)),
    coverage: (q) => counted(api.coverage(q)),
    open: (q, sink, signal) => counted(api.open(q, sink, signal)),
    stats: () => ({ ...stats, errors: { ...stats.errors } }),
  };
}
