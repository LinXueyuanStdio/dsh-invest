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
 * 3. **缓存键不含窗口,但缓存值记住「生效窗口」。** 键含 `from/to` 会让「每次
 *    请求带不同时间戳」的调用方永远命中不了;而窗口必须按周期取整 —— Vela 轮询
 *    `getBars(..., {limit:2})` 时不带 from/to,用原始 query 做键会让每次轮询都
 *    命中第一根 bar,图就冻在打开那一刻。
 * 4. **错误是类型化的 `FeedError`,不是字符串。** 路由据此映射状态码,界面据此
 *    区分「这个源没有这只票」与「上游暂时挂了」——两者的重试对象不同。
 *
 * 第一版**不落盘**:进程重启即失。这是刻意的,缓存的新鲜度由 `asOf` 暴露给界面,
 * 而不是假装持久化。
 *
 * @module dsh-invest/host/feed
 */

import { describeError } from '../../shared/errors.ts';
import type { InvestSettings, ProxySettings } from '../../shared/settings.ts';
import { createLru } from './lru.ts';
import { createProxyFetch, parseProxyUrl, type ProxyEndpoint } from './proxy.ts';
import { createVenues, normalizeBars, VENUES, type ExchangeVenueFactory, type Venue } from './venues.ts';
import { hostProviderOf, providerProxyOf } from '../../shared/settings.ts';

export { BINANCE, BINANCE_FUTURES, COINBASE, HYPERLIQUID, VENUES } from './venues.ts';
export type { Venue, VenueInit, VenueQuery } from './venues.ts';

/** 一根 K 线。`time` 是开盘时间的 epoch 毫秒(与 Vela 的 `OHLCV` 一致)。 */
export interface FeedBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  /** 计价货币成交额(交易所给的原生字段;没有时由调用方按 volume×price 近似)。 */
  quoteVolume?: number;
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
export interface FetchJsonInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** `fetch` 的可注入面(比 {@link FetchJson} 多一个 signal)。 */
export type FetchImpl = (
  input: string,
  init?: FetchJsonInit & { signal?: AbortSignal },
) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

/** 上游 JSON 读取面。注入而不是直接用 `fetch`,于是单测不碰网络。 */
export type FetchJson = (
  url: string,
  init?: FetchJsonInit,
) => Promise<{ status: number; body: unknown }>;

/** 缺省的上游超时:挂住的 socket 不能让路由/单飞永远 pending。 */
const DEFAULT_TIMEOUT_MS = 10_000;

/** 结构性判断 abort(DOMException 不一定是 `Error` 的实例)。 */
function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

/**
 * 用 `fetch` 造一个 {@link FetchJson}。
 *
 * body 解析失败时给 `undefined` 而不是抛:上游在 5xx 时常常回 HTML 错误页,
 * 那既不是网络错误也不是我们认得的 JSON —— 让 venue 的 `parse` 去报「响应解析
 * 失败」比在 HTTP 层说「请求失败」更接近真相。
 *
 * 每次调用都带 `AbortSignal.timeout(timeoutMs)`:一个挂住的上游 socket 不能把
 * 路由与单飞永远留在 pending。abort 折成一句带时长的说明,由 HostFeed 统一映射
 * 成 `upstream-error`。
 * @param doFetch - 注入的 fetch(测试);缺省是全局 `fetch`。
 * @param timeoutMs - 超时毫秒数(测试注入短值);缺省 10 秒。
 * @returns 读取面。
 */
export function createFetchJson(
  doFetch: FetchImpl = (input, init) => fetch(input, init),
  timeoutMs = DEFAULT_TIMEOUT_MS,
): FetchJson {
  return async (url, init) => {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await doFetch(url, { ...init, signal });
      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        // 读 body 时也可能被同一个 signal 打断 —— 那同样要说「超时」,
        // 而不是被当成坏 JSON 降级成 undefined。
        if (isAbortError(error)) throw error;
        body = undefined;
      }
      return { status: response.status, body };
    } catch (error) {
      if (isAbortError(error)) {
        throw new Error(`上游请求超时(${timeoutMs}ms),请稍后重试。`);
      }
      throw error;
    }
  };
}

/**
 * `createFetchJson` 的依赖面(代理与超时)。
 *
 * `createProxy` 是给测试的接缝:选中代理时用它造出站读取面,而不用真的拨号。
 * 生产路径缺省就是 {@link createProxyFetch}。
 */
export interface FeedTransportOptions {
  /** 注入的上游读取面;直连时用它(代理生效时**不**用它,免得绕过代理)。 */
  readonly fetchImpl?: FetchImpl;
  /** 超时毫秒数;缺省 10 秒。 */
  readonly timeoutMs?: number;
  /** 诊断出口(代理配置无效时用)。 */
  readonly warn?: (message: string) => void;
  /** 测试接缝:用给定代理造一个出站读取面。 */
  readonly createProxy?: (endpoint: ProxyEndpoint) => FetchImpl;
}

/**
 * 按设置造上游读取面。
 *
 * 代理**只在启用且地址合法时**生效:填了 `socks5://…` 或一个拼错的地址会回退到
 * 直连并告警 —— 静默直连会让用户以为流量走了代理,静默失败则让行情整个不可用,
 * 两者都比一句明确的告警坏。
 * @param settings - 规整后的设置。
 * @param options - 注入面。
 * @returns 上游读取面。
 */
export function createFetchJsonForProxy(
  proxy: ProxySettings,
  options: FeedTransportOptions = {},
): FetchJson {
  const endpoint = proxy.enabled ? parseProxyUrl(proxy.url) : undefined;
  if (endpoint === undefined) {
    if (proxy.enabled) {
      options.warn?.(`[dsh-invest] 代理地址不可用(只支持 http://),已回退直连:${proxy.url}`);
    }
    return createFetchJson(options.fetchImpl, options.timeoutMs);
  }
  const proxied = (options.createProxy ?? createProxyFetch)(endpoint);
  return createFetchJson(proxied, options.timeoutMs);
}

export function createFetchJsonFor(
  settings: InvestSettings,
  options: FeedTransportOptions = {},
): FetchJson {
  return createFetchJsonForProxy(settings.proxy, options);
}

/** `createHostFeedFor` 的构造面:传输面 + 插件 venue。 */
export interface HostFeedBuildOptions extends FeedTransportOptions {
  /** 注册表里的插件 venue;它们没有 `settings.providers` 配置,代理走全局。 */
  readonly pluginVenues?: readonly Venue[];
  /** 交易所 Key 派生源的 venue 工厂;缺省只认核心 Binance。 */
  readonly exchangeVenueFor?: ExchangeVenueFactory;
}

/**
 * 按设置造一个宿主行情缓存。
 *
 * 每次设置变化都造一个新的实例(见 `host/settings/runtime.ts`):旧实例的 LRU 与
 * 单飞属于旧配置,留着它等于让「改了 baseUrl」在第一次请求时被旧缓存盖掉。
 * @param settings - 规整后的设置。
 * @param options - 注入面。
 * @returns 行情缓存。
 */
export function createHostFeedFor(
  settings: InvestSettings,
  options: HostFeedBuildOptions = {},
): HostFeed {
  const venues = createVenues(
    settings,
    options.pluginVenues ?? [],
    options.exchangeVenueFor,
  );
  const transports = new Map<string, FetchJson>();
  const transportFor = (venueId: string): FetchJson => {
    let transport = transports.get(venueId);
    if (transport === undefined) {
      // 插件 venue 不在 settings.providers 里:没有 per-venue 配置时跟随全局代理。
      const provider = hostProviderOf(settings, venueId);
      const proxy = provider === undefined ? settings.proxy : providerProxyOf(settings, provider);
      transport = createFetchJsonForProxy(proxy, options);
      transports.set(venueId, transport);
    }
    return transport;
  };
  return createHostFeed({
    fetchJsonForVenue: transportFor,
    venues,
  });
}

/** 宿主行情缓存。 */
export interface HostFeed {
  /** 读一段序列。失败以 `FeedError` reject。 */
  bars(query: FeedQuery): Promise<FeedResult>;
}

/** 构造参数。 */
export interface HostFeedOptions {
  /** 上游读取面(没有 per-venue 时的缺省)。 */
  readonly fetchJson?: FetchJson;
  /** 按 venue 选上游读取面;用于每个源自己的代理。 */
  readonly fetchJsonForVenue?: (venueId: string) => FetchJson;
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

/** 校验并夹紧 `limit`;上限取传输层与 venue 两者更小的那个。 */
function normalizeLimit(limit: number | undefined, venue: Venue): number {
  if (limit === undefined) return Math.min(DEFAULT_LIMIT, venue.maxLimit);
  if (!Number.isFinite(limit)) {
    throw new FeedError('bad-args', 'limit 必须是有限数。');
  }
  return Math.min(MAX_LIMIT, venue.maxLimit, Math.max(1, Math.floor(limit)));
}

/**
 * 把时刻对齐到它所在 bar 的开盘时间。
 *
 * 只对**调用方没给**的窗口用:显式 from/to 原样透传(调用方说了算),而缺省窗口
 * 必须按周期取整,否则每一毫秒的 `now()` 都是新键,缓存永远命中不了 —— 反过来
 * 用原始 query(空窗口)做键,则永远命中第一根 bar。取整后同一根 bar 内共享缓存,
 * 跨到下一根自然重拉。
 * @param time - 时刻(epoch ms)。
 * @param barMs - 一根 bar 的毫秒数。
 * @returns bar 开盘时间。
 */
function bucketOf(time: number, barMs: number): number {
  return Math.floor(time / barMs) * barMs;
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
  if (venue.accepts !== undefined) {
    /*
     * 插件 venue 的 `accepts` 是外部代码:它抛错只该让这一只票变成 not-covered,
     * 不该以裸异常冒到路由。`accepts` 只回答形状,不回答「代码存不存在」——
     * 后者仍然由上游的空数据回答(upstream-error)。
     */
    let accepted = false;
    try {
      accepted = venue.accepts(ticker);
    } catch {
      accepted = false;
    }
    if (!accepted) {
      throw new FeedError('not-covered', `${venue.id} 不认识标的 ${ticker}。`);
    }
  }
  if (typeof query.timeframe !== 'string' || !venue.timeframes.includes(query.timeframe)) {
    throw new FeedError('not-covered', `${venue.id} 不支持周期 ${String(query.timeframe)}。`);
  }
  const limit = normalizeLimit(query.limit, venue);
  const barMs = timeframeMs(query.timeframe);
  const to = query.to ?? bucketOf(now(), barMs);
  if (!Number.isFinite(to)) {
    throw new FeedError('bad-args', 'to 必须是有限数。');
  }
  const from = query.from ?? to - limit * barMs;
  if (!Number.isFinite(from)) {
    throw new FeedError('bad-args', 'from 必须是有限数。');
  }
  if (from > to) {
    // 反过来的窗口到了 Binance 会变成一个 400,而 400 已被映射成
    // not-covered(未知标的)—— 那会把「参数写反」误报成「没有这只票」。
    throw new FeedError('bad-args', 'from 不能晚于 to。');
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
    // 键用**生效窗口**:缺省窗口已按 bar 取整,显式窗口原样。limit 也进键,
    // 所以「只改 limit」同样会重拉,而不是把宽窗口的答案当窄窗口的。
    windowKey: `${from}:${to}:${limit}`,
  };
}

/** 复制 bar 数组与每个 bar:调用方改了返回值也不能污染缓存。 */
function cloneBars(bars: readonly FeedBar[]): FeedBar[] {
  return bars.map((bar) => ({ ...bar }));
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
  let response: { status: number; body: unknown };
  try {
    // 构造请求也算这一步:超大日期会让 `Date#toISOString` 抛 RangeError,
    // 那同样是上游层失败,不该以裸异常冒到路由。
    const upstream = request.venue.request({
      ticker: request.ticker,
      timeframe: request.timeframe,
      from: request.from,
      to: request.to,
      limit: request.limit,
    });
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
  if (request.venue.notCoveredStatus.includes(response.status)) {
    // 参数已经校验过,所以这里的 4xx 只可能是「上游不认识这个标的」。
    throw new FeedError(
      'not-covered',
      `${request.venue.id} 没有这个标的(symbol=${request.ticker},HTTP ${response.status})。`,
    );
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
  const fallbackFetchJson = options.fetchJson;
  const fetchJsonFor = options.fetchJsonForVenue
    ?? (() => fallbackFetchJson
      ?? (() => { throw new Error('HostFeed 没有配置上游读取面。'); }));
  const venues = options.venues ?? VENUES;
  const now = options.now ?? (() => Date.now());
  const cache = createLru<string, CacheEntry>({ capacity: options.capacity ?? DEFAULT_CAPACITY });
  const flights = new Map<string, Promise<FeedResult>>();

  return {
    async bars(query) {
      const request = normalizeQuery(query, venues, now);
      const cached = cache.get(request.cacheKey);
      if (cached !== undefined && cached.windowKey === request.windowKey) {
        return { bars: cloneBars(cached.bars), asOf: cached.asOf };
      }
      const flightKey = `${request.cacheKey}\u0000${request.windowKey}`;
      const existing = flights.get(flightKey);
      if (existing !== undefined) return existing;
      const flight = fetchBars(request, fetchJsonFor(request.venue.id), now)
        .then((result) => {
          // 存副本:调用方拿到的数组与缓存里的是两份,改哪一份都不影响另一份。
          cache.set(request.cacheKey, {
            bars: cloneBars(result.bars),
            asOf: result.asOf,
            windowKey: request.windowKey,
          });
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
