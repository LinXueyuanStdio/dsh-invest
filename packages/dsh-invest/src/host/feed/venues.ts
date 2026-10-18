/**
 * 三个内置 venue:只描述 `feed` 的「怎么问」与「怎么读」。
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

/** Binance 现货 K 线。 */
export const BINANCE: Venue = {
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
     * 用 Binance 的**公共数据端点**而不是 api.binance.com:
     * 后者的地域限制/风控更严,在本机与部分 VPN 下会直接超时;前者是 Binance
     * 官方给公开行情用的镜像,同样的 klines 形状。真实交易 API 不在这里,也不该
     * 由核心持有凭据。
     */
    return { url: `https://data-api.binance.vision/api/v3/klines?${params.toString()}` };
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
      };
    }));
  },
};

/** Coinbase 交易所 K 线(列序与 Binance 不同)。 */
export const COINBASE: Venue = {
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
      url: `https://api.exchange.coinbase.com/products/${encodeURIComponent(query.ticker)}/candles?${params.toString()}`,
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

/** Hyperliquid 永续 K 线。 */
export const HYPERLIQUID: Venue = {
  id: 'hyperliquid',
  provider: 'hyperliquid',
  timeframes: Object.keys(HYPERLIQUID_INTERVALS),
  maxLimit: 5000,
  // Hyperliquid 对未知 coin 回 200 + 空数组,没有可判定的 4xx。
  notCoveredStatus: [],

  request(query) {
    return {
      url: 'https://api.hyperliquid.xyz/info',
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

/** 默认注册的三个 venue(顺序即诊断输出顺序)。 */
export const VENUES: readonly Venue[] = [BINANCE, COINBASE, HYPERLIQUID];
