/**
 * 内置 venue:只描述 `feed` 的「怎么问」与「怎么读」。
 *
 * 每个 venue 都是两份纯函数配置:构造上游请求、解析上游 JSON。它们**不做**
 * 参数校验、不碰缓存 —— 那些属于 {@link ./index.ts} 的 HostFeed。这样同一份
 * venue 配置既能被 HostFeed 使用,也能被单测直接调用,而错误映射只有一处。
 *
 * Vela 的规范周期是**分钟数**的字符串(`'60'` = 60 分钟)加 `D/W/M`,不是交易所
 * 各自的写法。所以三张映射表是唯一事实源:`timeframes` 从表的 key 派生,不可能
 * 出现「声称支持 4h、实际拼出 4H」的漂移。
 *
 * @module dsh-invest/host/feed/venues
 */

import type {
  BuiltinProviderSettings,
  CustomProviderSettings,
  ExchangeSourceSettings,
  InvestSettings,
} from '../../shared/settings.ts';
import type { FeedBar } from './index.ts';

/** 一次上游请求的初始化面(`fetch` 的子集)。 */
export interface VenueInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** 已经过校验的请求参数。 */
export interface VenueQuery {
  readonly ticker: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
}

/** 一个交易所的接入配置。 */
export interface Venue {
  /** venue id,也是路由里的 `:venue`。 */
  readonly id: string;
  /** Vela 的 provider 名(`binance` / `coinbase` / `hyperliquid`)。 */
  readonly provider: string;
  /** 支持的 Vela 规范周期。 */
  readonly timeframes: readonly string[];
  /**
   * 单次上游请求的根数上限。HostFeed 把 `limit` 夹到
   * `min(MAX_LIMIT, maxLimit)`:路由的 5000 是**传输层**上限,不是交易所的。
   */
  readonly maxLimit: number;
  /**
   * 这些 HTTP 状态说明**上游没有这个标的**(而不是它暂时坏了)。
   * 参数已由 HostFeed 校验过,所以 400 只可能是 symbol/interval 不被认识。
   */
  readonly notCoveredStatus: readonly number[];
  /**
   * 这个源认不认这个 ticker(可选)。
   *
   * 有些上游对不认识的代码回 200 + 空数组,靠状态码分不出「没有这只票」与
   * 「上游挂了」。`false` 折成 `not-covered`;抛错也按 `false` 处理 —— 插件
   * 自己的 bug 不该把路由打成 500。
   */
  accepts?(ticker: string): boolean;
  /** 构造上游请求。参数由 HostFeed 校验过。 */
  request(query: VenueQuery): { url: string; init?: VenueInit };
  /** 解析上游 JSON 成升序、去重的 K 线。 */
  parse(payload: unknown): FeedBar[];
}

/**
 * 把上游的一个数字字段读成有限数。
 *
 * 交易所会把价格/成交量以**字符串**给出(Binance 的历史响应就是这样),所以
 * `Number()` 是常态而不是容错。读到非数时抛错,由 HostFeed 折成 `upstream-error`:
 * 一根 NaN 的 K 线画不出来,而 0 会被当成真实价格 —— 后者更坏。
 * @param value - 上游字段。
 * @param where - 出错时指回哪一行/哪个字段。
 * @returns 有限数。
 */
export function numberOf(value: unknown, where: string): number {
  // 只认**数**或非空数字字符串。`Number(null)`/`Number('')`/`Number(false)` 都是
  // 0,照单全收会把「上游漏了一列」画成一根价格为 0 的 K 线。
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`${where} 不是数字:${String(value)}`);
}

/** 上游响应必须是一个数组(一页 K 线)。 */
function rowsOf(payload: unknown): unknown[][] {
  if (!Array.isArray(payload)) throw new Error('上游响应不是数组。');
  return payload.map((row) => {
    if (!Array.isArray(row)) throw new Error('上游响应的一行不是数组。');
    return row;
  });
}

/** 上游响应必须是一个对象(Hyperliquid 的一根 K 线)。 */
function recordOf(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('上游响应的一根 K 线不是对象。');
  }
  return payload as Record<string, unknown>;
}

/**
 * 按开盘时间升序、同一时间只留最后一条。
 *
 * 去重留**最后**一条而不是第一条:分页拉取时后一页的同一根 K 线是更新的一份
 * (正在形成的蜡烛会变),留旧的等于把已经变过的 OHLC 又画回去。
 * @param bars - 上游顺序可能乱、可能重复。
 * @returns 新数组。
 */
export function normalizeBars(bars: readonly FeedBar[]): FeedBar[] {
  const byTime = new Map<number, FeedBar>();
  for (const bar of bars) byTime.set(bar.time, bar);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Binance interval 映射(Vela 分钟 → Binance 写法)。 */
const BINANCE_INTERVALS: Record<string, string> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '1h',
  '240': '4h',
  D: '1d',
  W: '1w',
  M: '1M',
};

/**
 * Coinbase granularity 映射(秒)。
 *
 * key 是 Vela 的分钟数,value 才是 Coinbase 的秒:`'60'` = 60 分钟 → 3600 秒。
 * Coinbase 只提供这六档,所以它的 `timeframes` 只有这六个,而不是「支持任意周期
 * 但请求会 400」。
 */
const COINBASE_GRANULARITY: Record<string, number> = {
  '1': 60,
  '5': 300,
  '15': 900,
  '60': 3600,
  '360': 21_600,
  D: 86_400,
};

/** Hyperliquid interval 映射(直接用 Vela 写法)。 */
const HYPERLIQUID_INTERVALS: Record<string, string> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '1h',
  '240': '4h',
  D: '1d',
  W: '1w',
  M: '1M',
};

/**
 * Binance 现货 K 线。
 * @param baseUrl - 接口 origin(设置页可改,默认公共数据端点)。
 */
export function binanceVenue(baseUrl: string): Venue {
  return {
    id: 'binance',
    provider: 'binance',
    timeframes: Object.keys(BINANCE_INTERVALS),
    maxLimit: 1000,
    // 参数已校验;Binance 对不认识的 symbol 回 400。
    notCoveredStatus: [400],

    request(query) {
      const params = new URLSearchParams({
        symbol: query.ticker,
        interval: BINANCE_INTERVALS[query.timeframe] ?? query.timeframe,
        limit: String(query.limit),
        startTime: String(query.from),
        endTime: String(query.to),
      });
      /*
       * 默认用 Binance 的**公共数据端点**而不是 api.binance.com:
       * 后者的地域限制/风控更严,在本机与部分 VPN 下会直接超时;前者是 Binance
       * 官方给公开行情用的镜像,同样的 klines 形状。真实交易 API 不在这里,也不该
       * 由核心持有凭据。
       */
      return { url: `${baseUrl}/api/v3/klines?${params.toString()}` };
    },

    parse(payload) {
      return normalizeBars(rowsOf(payload).map((row, index) => {
        const where = `Binance 第 ${index} 行`;
        return {
          time: numberOf(row[0], `${where}的 openTime`),
          open: numberOf(row[1], `${where}的 open`),
          high: numberOf(row[2], `${where}的 high`),
          low: numberOf(row[3], `${where}的 low`),
          close: numberOf(row[4], `${where}的 close`),
          volume: numberOf(row[5], `${where}的 volume`),
          // 老 fixture / 非现货源可能只给 6 列;有第 8 列时才是真实计价成交额。
          ...(row.length > 7 ? { quoteVolume: numberOf(row[7], `${where}的 quoteVolume`) } : {}),
        };
      }));
    },
  };
}

/** Binance 的出厂配置(测试与 `createVenues` 的默认值都读它)。 */
export const BINANCE: Venue = binanceVenue('https://data-api.binance.vision');

/**
 * Binance Spot Testnet 的 K 线。
 *
 * 与 live 共用解析与周期表,只把 id/provider 分开,否则设置里两个源会互相覆盖。
 * @param baseUrl - 接口 origin。
 */
export function binanceTestnetVenue(baseUrl: string): Venue {
  const venue = binanceVenue(baseUrl);
  return { ...venue, id: 'binance-testnet', provider: 'binance-testnet' };
}

/**
 * Binance USDⓈ-M 永续的 K 线。
 *
 * 与现货共用响应形状与周期字母表(第 0–7 列语义相同),差异只有两处:路径是
 * `/fapi/v1/klines` 而不是 `/api/v3/klines`,单页上限是 1500 而不是 1000。
 * id 不能带连字符,原因见 `shared/settings.ts` 的 BUILTIN_PROVIDERS。
 * @param baseUrl - 接口 origin。
 */
export function binanceFuturesVenue(baseUrl: string): Venue {
  const spot = binanceVenue(baseUrl);
  return {
    ...spot,
    id: 'binancefutures',
    provider: 'binancefutures',
    maxLimit: 1500,

    request(query) {
      const params = new URLSearchParams({
        symbol: query.ticker,
        interval: BINANCE_INTERVALS[query.timeframe] ?? query.timeframe,
        limit: String(query.limit),
        startTime: String(query.from),
        endTime: String(query.to),
      });
      return { url: `${baseUrl}/fapi/v1/klines?${params.toString()}` };
    },
  };
}

/** Binance 永续的出厂配置。 */
export const BINANCE_FUTURES: Venue = binanceFuturesVenue('https://fapi.binance.com');

/**
 * Coinbase 交易所 K 线(列序与 Binance 不同)。
 * @param baseUrl - 接口 origin。
 */
export function coinbaseVenue(baseUrl: string): Venue {
  return {
    id: 'coinbase',
    provider: 'coinbase',
    timeframes: Object.keys(COINBASE_GRANULARITY),
    maxLimit: 300,
    // 未知 product 回 404。
    notCoveredStatus: [404],

    request(query) {
      const params = new URLSearchParams({
        granularity: String(COINBASE_GRANULARITY[query.timeframe] ?? 60),
        start: new Date(query.from).toISOString(),
        end: new Date(query.to).toISOString(),
      });
      return {
        url: `${baseUrl}/products/${encodeURIComponent(query.ticker)}/candles?${params.toString()}`,
      };
    },

    parse(payload) {
      return normalizeBars(rowsOf(payload).map((row, index) => {
        const where = `Coinbase 第 ${index} 行`;
        // Coinbase 的顺序是 [time, low, high, open, close, volume],时间单位是秒。
        return {
          time: numberOf(row[0], `${where}的 time`) * 1000,
          low: numberOf(row[1], `${where}的 low`),
          high: numberOf(row[2], `${where}的 high`),
          open: numberOf(row[3], `${where}的 open`),
          close: numberOf(row[4], `${where}的 close`),
          volume: numberOf(row[5], `${where}的 volume`),
        };
      }));
    },
  };
}

/** Coinbase 的出厂配置。 */
export const COINBASE: Venue = coinbaseVenue('https://api.exchange.coinbase.com');

/**
 * Hyperliquid 永续 K 线。
 * @param baseUrl - 接口 origin(它的端点是 `POST <baseUrl>/info`)。
 */
export function hyperliquidVenue(baseUrl: string): Venue {
  return {
    id: 'hyperliquid',
    provider: 'hyperliquid',
    timeframes: Object.keys(HYPERLIQUID_INTERVALS),
    maxLimit: 5000,
    // Hyperliquid 对未知 coin 回 200 + 空数组,没有可判定的 4xx。
    notCoveredStatus: [],

    request(query) {
      return {
        url: `${baseUrl}/info`,
        init: {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'candleSnapshot',
            req: {
              coin: query.ticker,
              interval: HYPERLIQUID_INTERVALS[query.timeframe] ?? query.timeframe,
              startTime: query.from,
              endTime: query.to,
            },
          }),
        },
      };
    },

    parse(payload) {
      if (!Array.isArray(payload)) throw new Error('上游响应不是数组。');
      return normalizeBars(payload.map((item, index) => {
        const row = recordOf(item);
        const where = `Hyperliquid 第 ${index} 根`;
        return {
          time: numberOf(row['t'], `${where}的 t`),
          open: numberOf(row['o'], `${where}的 o`),
          high: numberOf(row['h'], `${where}的 h`),
          low: numberOf(row['l'], `${where}的 l`),
          close: numberOf(row['c'], `${where}的 c`),
          volume: numberOf(row['v'], `${where}的 v`),
        };
      }));
    },
  };
}

/** Hyperliquid 的出厂配置。 */
export const HYPERLIQUID: Venue = hyperliquidVenue('https://api.hyperliquid.xyz');

/** 默认注册的三个 venue(顺序即诊断输出顺序)。 */
export const VENUES: readonly Venue[] = [BINANCE, COINBASE, HYPERLIQUID];

/**
 * 通用数据源支持的周期。
 *
 * 与三个内置源不同,这里没有「上游实际支持哪些」的信息 —— 通用契约本身不包含
 * 能力声明。放宽到 Vela 的全集,让用户自己按上游的脾气填;上游不支持时它会回
 * 4xx,由 `notCoveredStatus` 折成 `not-covered`。
 */
export const GENERIC_TIMEFRAMES: readonly string[] = ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'];

/**
 * 把 URL 模板里的占位符换成实际值。
 *
 * ticker/timeframe 必须做 URL 编码:`BTC-USD` 没事,但一个带 `?` 或 `/` 的
 * ticker(某些聚合源的写法)会直接把查询串截断。数值参数原样拼。
 * @param template - 含 `{ticker}` / `{timeframe}` / `{from}` / `{to}` / `{limit}` 的模板。
 * @param query - 已校验的请求参数。
 * @returns 实际请求的 URL。
 */
export function renderUrlTemplate(template: string, query: VenueQuery): string {
  const values: Record<string, string> = {
    ticker: encodeURIComponent(query.ticker),
    timeframe: encodeURIComponent(query.timeframe),
    from: String(query.from),
    to: String(query.to),
    limit: String(query.limit),
  };
  // 不认识的 `{...}` 原样保留:模板里可能有上游自己的模板语法,静默替换成空串
  // 会让请求指向一个少了一段路径的地址。
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    (Object.hasOwn(values, name) ? values[name]! : match));
}

/** 通用响应的 `{ bars: [...] }` 形态;数组形态由调用方先判。 */
function barsOf(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (typeof payload === 'object' && payload !== null) {
    const bars = (payload as { bars?: unknown }).bars;
    if (Array.isArray(bars)) return bars;
  }
  throw new Error('通用数据源响应既不是数组,也没有 bars 数组。');
}

/**
 * 解析通用数据源的一行。
 *
 * 契约是 `[time, open, high, low, close, volume]`:time 是 epoch **毫秒**,与宿主
 * 出站统一(不猜秒/毫秒 —— 猜错的表现是整张图跑回 1970 年)。volume 可缺省:
 * 不是每个数据源都给成交量,而 Vela 的 OHLCV 不要求它。
 * @param row - 上游的一行。
 * @param index - 行号(错误信息用)。
 * @returns 一根 K 线。
 */
function genericBar(row: unknown, index: number): FeedBar {
  if (!Array.isArray(row)) throw new Error(`通用数据源第 ${index} 行不是数组。`);
  const where = `通用数据源第 ${index} 行`;
  const bar: FeedBar = {
    time: numberOf(row[0], `${where}的 time`),
    open: numberOf(row[1], `${where}的 open`),
    high: numberOf(row[2], `${where}的 high`),
    low: numberOf(row[3], `${where}的 low`),
    close: numberOf(row[4], `${where}的 close`),
  };
  const volume = row[5];
  if (volume !== undefined && volume !== null) bar.volume = numberOf(volume, `${where}的 volume`);
  return bar;
}

/**
 * 解析通用数据源的响应。
 * @param payload - 上游 JSON:数组,或 `{ bars: [...] }`。
 * @returns 升序、去重的 K 线。
 */
export function parseGenericBars(payload: unknown): FeedBar[] {
  return normalizeBars(barsOf(payload).map(genericBar));
}

/** 一个内置源的工厂表。缺一个 id 就会让设置里那一项变成死开关,所以用满键映射。 */
const BUILTIN_FACTORIES: Record<string, (baseUrl: string) => Venue> = {
  binance: binanceVenue,
  'binance-testnet': binanceTestnetVenue,
  binancefutures: binanceFuturesVenue,
  coinbase: coinbaseVenue,
  hyperliquid: hyperliquidVenue,
};

/**
 * 造一个通用 venue。
 * @param provider - 用户配置的数据源。
 * @returns venue。
 */
function genericVenue(provider: CustomProviderSettings): Venue {
  return {
    id: provider.id,
    provider: provider.id,
    timeframes: GENERIC_TIMEFRAMES,
    maxLimit: 5000,
    // 参数已由 HostFeed 校验,4xx 只可能是「上游不认识这个 ticker/周期」。
    notCoveredStatus: [400, 404],
    request(query) {
      return { url: renderUrlTemplate(provider.urlTemplate, query) };
    },
    parse: parseGenericBars,
  };
}

/**
 * 一个由交易所 Key 派生的数据源。
 *
 * 生产路径由 `ctx.investExchanges` 的适配器提供 venue;这个缺省实现只服务核心
 * 自己的 Binance 源(以及没有适配器注册表的测试/简化部署)。它与内置
 * `binance` / `binancefutures` 共用请求与解析,**只换 id**:每把 Key 的数据源卡
 * 是一条独立的 venue,否则两张卡会互相覆盖。
 * @param source - 派生数据源设置。
 * @returns venue;非 Binance 源返回 undefined。
 */
function defaultExchangeVenue(source: ExchangeSourceSettings): Venue | undefined {
  if (source.exchangeId !== 'binance') return undefined;
  const venue = source.market === 'perp'
    ? binanceFuturesVenue(source.baseUrl)
    : source.market === 'spot' ? binanceVenue(source.baseUrl) : undefined;
  return venue === undefined ? undefined : { ...venue, id: source.id, provider: venue.provider };
}

/** 把一条派生数据源折成 venue 的工厂(生产环境由适配器注册表提供)。 */
export type ExchangeVenueFactory = (source: ExchangeSourceSettings) => Venue | undefined;

/**
 * 把设置折成交给 `HostFeed` 的 venue 集合。
 *
 * 只收**启用**的:关掉一个源必须让它从路由上消失(否则图表会继续取它的数,
 * 而「关掉」看起来什么都没发生)。顺序即设置页顺序 —— 诊断输出与桥接行为一致。
 *
 * 插件 venue 排在最后:它们没有设置项,装上就该生效。按 id 去重且**先到者胜出**
 * —— 一个插件与内置/自定义撞名时只是它自己不生效,不能让整条行情路径抛错。
 * @param settings - 规整后的设置。
 * @param pluginVenues - 注册表里的插件 venue(缺省空)。
 * @param exchangeVenueFor - 交易所适配器的 venue 工厂;缺省只认核心 Binance。
 * @returns venue 列表(可能为空:用户把所有源都关了)。
 */
export function createVenues(
  settings: InvestSettings,
  pluginVenues: readonly Venue[] = [],
  exchangeVenueFor: ExchangeVenueFactory = defaultExchangeVenue,
): Venue[] {
  const builtins = settings.builtins
    .filter((provider: BuiltinProviderSettings) => provider.enabled)
    .map((provider) => BUILTIN_FACTORIES[provider.id]!(provider.baseUrl));
  const custom = settings.custom
    .filter((provider) => provider.enabled)
    .map(genericVenue);
  const exchanges = settings.exchangeSources
    .filter((provider) => provider.enabled)
    .flatMap((source) => {
      const venue = exchangeVenueFor(source);
      return venue === undefined ? [] : [venue];
    });
  const seen = new Set<string>();
  const venues: Venue[] = [];
  for (const venue of [...builtins, ...custom, ...exchanges, ...pluginVenues]) {
    if (seen.has(venue.id)) continue;
    seen.add(venue.id);
    venues.push(venue);
  }
  return venues;
}
