/**
 * 宿主行情缓存(HostFeed)。
 *
 * 三个交易所共用一条流水线:**校验 → LRU → 单飞 → 上游 → 解析 → 缓存**。
 * venue 只是配置(见 {@link ./venues.ts}),所以新增一个交易所不需要碰这里。
 *
 * 四条不变量,每条都对应一类真实故障:
 *
 * 1. **失败不进缓存。** 否则一次 429 会被固化到进程结束,用户点重试也打不到上游。
 * 2. **同 key 并发只打一次上游。** 画布 + 状态行 + 指标引擎可能同时要同一根序列,
 *    各自打一次就是三次限速风险。
 * 3. **缓存键不含窗口,但缓存值记住窗口。** 键含 `from/to` 会让「每次请求带不同
 *    时间戳」的调用方永远命中不了;值记住窗口则是为了不把一次更窄的响应当成
 *    另一个窗口的答案。
 * 4. **错误是类型化的 `FeedError`,不是字符串。** 路由据此映射状态码,界面据此
 *    区分「这个源没有这只票」与「上游暂时挂了」——两者的重试对象不同。
 *
 * 第一版**不落盘**:进程重启即失。这是刻意的,缓存的新鲜度由 `asOf` 暴露给界面,
 * 而不是假装持久化。
 *
 * @module dsh-invest/host/feed
 */

import { describeError } from '../../shared/errors.ts';
import { createLru } from './lru.ts';
import { normalizeBars, VENUES, type Venue } from './venues.ts';

export { BINANCE, COINBASE, HYPERLIQUID, VENUES } from './venues.ts';
export type { Venue, VenueInit, VenueQuery } from './venues.ts';

/** 一根 K 线。`time` 是开盘时间的 epoch 毫秒(与 Vela 的 `OHLCV` 一致)。 */
export interface FeedBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** 一次读取请求。`venue` 是 venue id(路由里的 `:venue`)。 */
export interface FeedQuery {
  venue: string;
  ticker: string;
  timeframe: string;
  from?: number;
  to?: number;
  limit?: number;
}

/** 一次读取结果。`asOf` 是这次**真正打到上游**的时刻,缓存命中时保持原值。 */
export interface FeedResult {
  bars: FeedBar[];
  asOf: number;
}

/** 失败码的封闭集合 —— 路由与客户端适配器都按它翻译。 */
export type FeedErrorCode = 'not-covered' | 'rate-limited' | 'upstream-error' | 'bad-args';

/** 带失败码的错误。 */
export class FeedError extends Error {
  readonly code: FeedErrorCode;

  constructor(code: FeedErrorCode, message: string) {
    super(message);
    this.name = 'FeedError';
    this.code = code;
  }
}

/** `fetch` 请求的最小面。 */
export type FetchImpl = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

/** 上游 JSON 读取面。注入而不是直接用 `fetch`,于是单测不碰网络。 */
export type FetchJson = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ status: number; body: unknown }>;

/**
 * 用 `fetch` 造一个 {@link FetchJson}。
 *
 * body 解析失败时给 `undefined` 而不是抛:上游在 5xx 时常常回 HTML 错误页,
 * 那既不是网络错误也不是我们认得的 JSON —— 让 venue 的 `parse` 去报「响应解析
 * 失败」比在 HTTP 层说「请求失败」更接近真相。
 * @param doFetch - 注入的 fetch(测试);缺省是全局 `fetch`。
 * @returns 读取面。
 */
export function createFetchJson(
  doFetch: FetchImpl = (input, init) => fetch(input, init),
): FetchJson {
  return async (url, init) => {
    const response = await doFetch(url, init);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  };
}

/** 宿主行情缓存。 */
export interface HostFeed {
  /** 读一段序列。失败以 `FeedError` reject。 */
  bars(query: FeedQuery): Promise<FeedResult>;
}

/** 构造参数。 */
export interface HostFeedOptions {
  /** 上游读取面。 */
  readonly fetchJson: FetchJson;
  /** 覆盖 venue 集合(测试/扩展用),缺省是三个内置 venue。 */
  readonly venues?: readonly Venue[];
  /** 时钟(测试注入)。 */
  readonly now?: () => number;
  /** LRU 容量(条序列),缺省 256。 */
  readonly capacity?: number;
}

/** `limit` 的缺省值与上限;路由也按上限校验。 */
export const DEFAULT_LIMIT = 300;
/** 单次请求的 K 线上限。 */
export const MAX_LIMIT = 5000;
/** 缺省 LRU 容量(条序列)。 */
const DEFAULT_CAPACITY = 256;

/** 一天/一周/一月的毫秒数。数字周期按分钟解释(Vela 的规范)。 */
const UNIT_MS: Record<string, number> = {
  D: 86_400_000,
  W: 604_800_000,
  M: 2_592_000_000,
};

/** 一个周期大约多长,只用于「没给 from」时反推默认窗口。 */
function timeframeMs(timeframe: string): number {
  const unit = UNIT_MS[timeframe];
  return unit ?? (Number.isFinite(Number(timeframe)) ? Number(timeframe) * 60_000 : 60_000);
}

/** 校验并夹紧 `limit`。 */
function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  if (!Number.isFinite(limit)) {
    throw new FeedError('bad-args', 'limit 必须是有限数。');
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

/** 校验后的请求,内部用。 */
interface NormalizedQuery {
  readonly venue: Venue;
  readonly ticker: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
  readonly cacheKey: string;
  readonly windowKey: string;
}

/** 校验参数;任何不合规都折成 `FeedError`。 */
function normalizeQuery(
  query: FeedQuery,
  venues: readonly Venue[],
  now: () => number,
): NormalizedQuery {
  const venue = venues.find((candidate) => candidate.id === query.venue);
  if (venue === undefined) {
    throw new FeedError('not-covered', `没有这个 venue:${String(query.venue)}。`);
  }
  const ticker = typeof query.ticker === 'string' ? query.ticker.trim() : '';
  if (ticker === '') {
    throw new FeedError('bad-args', 'ticker 不能为空。');
  }
  if (typeof query.timeframe !== 'string' || !venue.timeframes.includes(query.timeframe)) {
    throw new FeedError('not-covered', `${venue.id} 不支持周期 ${String(query.timeframe)}。`);
  }
  const limit = normalizeLimit(query.limit);
  const to = query.to ?? now();
  if (!Number.isFinite(to)) {
    throw new FeedError('bad-args', 'to 必须是有限数。');
  }
  const from = query.from ?? to - limit * timeframeMs(query.timeframe);
  if (!Number.isFinite(from)) {
    throw new FeedError('bad-args', 'from 必须是有限数。');
  }
  return {
    venue,
    ticker,
    timeframe: query.timeframe,
    from,
    to,
    limit,
    // 缓存键:**不含窗口**。窗口记在缓存值上(见文件头不变量 3)。
    cacheKey: [venue.id, ticker, query.timeframe].join('\u0000'),
    // 用调用方**原样**给的窗口,而不是算出来的默认窗口 —— 后者每次都在变。
    windowKey: `${String(query.from ?? '')}:${String(query.to ?? '')}:${String(limit)}`,
  };
}

/** 缓存条目。`windowKey` 让「同 key 不同窗口」能被识别出来。 */
interface CacheEntry {
  readonly bars: FeedBar[];
  readonly asOf: number;
  readonly windowKey: string;
}

/** 打一次上游并把一切失败折成 `FeedError`。 */
async function fetchBars(
  request: NormalizedQuery,
  fetchJson: FetchJson,
  now: () => number,
): Promise<FeedResult> {
  const upstream = request.venue.request({
    ticker: request.ticker,
    timeframe: request.timeframe,
    from: request.from,
    to: request.to,
    limit: request.limit,
  });
  let response: { status: number; body: unknown };
  try {
    response = await fetchJson(upstream.url, upstream.init);
  } catch (error) {
    throw new FeedError(
      'upstream-error',
      `${request.venue.id} 请求失败:${describeError(error)}`,
    );
  }
  if (response.status === 429) {
    throw new FeedError('rate-limited', `${request.venue.id} 上游限速(HTTP 429),请稍后再试。`);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new FeedError(
      'upstream-error',
      `${request.venue.id} 上游返回 HTTP ${response.status}。`,
    );
  }
  let bars: FeedBar[];
  try {
    bars = normalizeBars(request.venue.parse(response.body));
  } catch (error) {
    throw new FeedError(
      'upstream-error',
      `${request.venue.id} 响应解析失败:${describeError(error)}`,
    );
  }
  return { bars, asOf: now() };
}

/**
 * 造一个宿主行情缓存。
 * @param options - 上游读取面、venue 集合、时钟与容量。
 * @returns 缓存面。
 */
export function createHostFeed(options: HostFeedOptions): HostFeed {
  const fetchJson = options.fetchJson;
  const venues = options.venues ?? VENUES;
  const now = options.now ?? (() => Date.now());
  const cache = createLru<string, CacheEntry>({ capacity: options.capacity ?? DEFAULT_CAPACITY });
  const flights = new Map<string, Promise<FeedResult>>();

  return {
    async bars(query) {
      const request = normalizeQuery(query, venues, now);
      const cached = cache.get(request.cacheKey);
      if (cached !== undefined && cached.windowKey === request.windowKey) {
        return { bars: cached.bars, asOf: cached.asOf };
      }
      const flightKey = `${request.cacheKey}\u0000${request.windowKey}`;
      const existing = flights.get(flightKey);
      if (existing !== undefined) return existing;
      const flight = fetchBars(request, fetchJson, now)
        .then((result) => {
          cache.set(request.cacheKey, { ...result, windowKey: request.windowKey });
          return result;
        })
        .finally(() => {
          flights.delete(flightKey);
        });
      flights.set(flightKey, flight);
      return flight;
    },
  };
}
