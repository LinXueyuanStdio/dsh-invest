/**
 * 内置 venue 的 WebSocket 频道描述。
 *
 * 与 {@link ./venues.ts} 同一条纪律:这里只有纯函数配置(频道怎么拼、上游帧怎么读),
 * 连接、重连、回退轮询都在 {@link ./live.ts}。新增一个支持推送的交易所 = 加一个
 * 描述,不碰连接逻辑。
 *
 * **只有明确写在这里的 venue 才走 WebSocket。** 没有描述的 venue(Coinbase、插件源)
 * 直接落到 HTTP 轮询 —— 猜一个频道比慢一拍更坏。
 *
 * @module dsh-invest/host/feed/streams
 */

import type { FeedBar } from './index.ts';

/** 上游帧解析结果;`closed` 只在上游明确给了「这根已收盘」时才为 true。 */
export interface StreamBar {
  readonly bar: FeedBar;
  readonly closed?: boolean;
}

/** 一次实时读取的查询(与 `FeedQuery` 的子集一致)。 */
export interface StreamQuery {
  readonly ticker: string;
  readonly timeframe: string;
}

/**
 * 一个 venue 的推送描述。
 *
 * `subscribe` 只给 URL 不自带频道的交易所(Hyperliquid);连上后把返回值原样
 * `JSON.stringify` 发出去。
 */
export interface VenueStream {
  /** venue id,与 `Venue.id` 同一份取值。 */
  readonly id: string;
  /** 频道 URL;这个周期/标的组合不支持时返回 undefined(调用方回退轮询)。 */
  url(query: StreamQuery): string | undefined;
  /** 上游帧 → K 线;读不懂就返回空数组,不抛(一帧坏数据不该断整条推送)。 */
  parse(payload: unknown): StreamBar[];
  /** 连上后要发的订阅帧;URL 自带频道时为 undefined。 */
  subscribe?(query: StreamQuery): unknown;
}

/** Binance 周期映射(Vela 分钟写法 → Binance interval)。 */
const BINANCE_INTERVALS: Record<string, string> = {
  '1': '1m',
  '3': '3m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '1h',
  '120': '2h',
  '240': '4h',
  '360': '6h',
  '480': '8h',
  '720': '12h',
  D: '1d',
  W: '1w',
  M: '1M',
};

/** Hyperliquid 周期映射(与 REST 同一套写法)。 */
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

/** 有限数;字符串数字也认(交易所把价格写成字符串是常态)。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** 上游把一根 K 线放在 `k` 里(Binance)或直接给出。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/**
 * 读 Binance 的 kline 帧。
 *
 * 单个流是 `{e:'kline',k:{…}}`;组合流多包一层 `{stream,data}`。`x` 是上游
 * 自己的「这根已收盘」,比按时间猜可靠。
 * @param payload - 解帧后的 JSON。
 * @returns 最多一根 K 线。
 */
export function parseBinanceFrame(payload: unknown): StreamBar[] {
  const outer = recordOf(payload);
  if (outer === undefined) return [];
  const frame = recordOf(outer['data']) ?? outer;
  const k = recordOf(frame['k']);
  if (k === undefined) return [];
  const time = numberOf(k['t']);
  const open = numberOf(k['o']);
  const high = numberOf(k['h']);
  const low = numberOf(k['l']);
  const close = numberOf(k['c']);
  if (time === undefined || open === undefined || high === undefined || low === undefined || close === undefined) {
    return [];
  }
  const volume = numberOf(k['v']);
  return [{
    bar: { time, open, high, low, close, ...(volume === undefined ? {} : { volume }) },
    closed: k['x'] === true,
  }];
}

/**
 * 读 Hyperliquid 的 candle 帧。
 *
 * 它不提供「已收盘」标志;调用方按「出现更晚的一根」判断上一根已收盘。
 * @param payload - 解帧后的 JSON。
 * @returns 最多一根 K 线。
 */
export function parseHyperliquidFrame(payload: unknown): StreamBar[] {
  const outer = recordOf(payload);
  if (outer === undefined) return [];
  const data = recordOf(outer['data']);
  if (data === undefined) return [];
  const time = numberOf(data['t']);
  const open = numberOf(data['o']);
  const high = numberOf(data['h']);
  const low = numberOf(data['l']);
  const close = numberOf(data['c']);
  if (time === undefined || open === undefined || high === undefined || low === undefined || close === undefined) {
    return [];
  }
  const volume = numberOf(data['v']);
  return [{
    bar: { time, open, high, low, close, ...(volume === undefined ? {} : { volume }) },
  }];
}

/** 交易标的 → 交易所 ticker(与价格轮询同一条规则)。 */
export function tickerOf(ticker: string): string {
  return ticker.replace(/[^A-Za-z0-9]/gu, '').toUpperCase();
}

/**
 * 造一个 Binance 现货/永续的推送描述。
 * @param id - venue id。
 * @param origin - WebSocket origin(不含 `/ws`)。
 * @param path - 频道路径前缀;现货与永续都是 `/ws`。
 * @returns 推送描述。
 */
function binanceStream(id: string, origin: string, path = '/ws'): VenueStream {
  return {
    id,
    url(query) {
      const interval = BINANCE_INTERVALS[query.timeframe];
      if (interval === undefined) return undefined;
      return `${origin}${path}/${tickerOf(query.ticker).toLowerCase()}@kline_${interval}`;
    },
    parse: parseBinanceFrame,
  };
}

/**
 * Hyperliquid 的推送描述。
 * @returns 推送描述。
 */
function hyperliquidStream(): VenueStream {
  return {
    id: 'hyperliquid',
    url() {
      return 'wss://api.hyperliquid.xyz/ws';
    },
    subscribe(query) {
      const interval = HYPERLIQUID_INTERVALS[query.timeframe];
      if (interval === undefined) return undefined;
      return {
        method: 'subscribe',
        subscription: { type: 'candle', coin: tickerOf(query.ticker), interval },
      };
    },
    parse: parseHyperliquidFrame,
  };
}

/**
 * 内置推送描述。
 *
 * Binance 用 `data-stream.binance.vision`:它是官方给公开行情用的 WebSocket 镜像,
 * 与 `data-api` REST 同源同形状;实盘交易端点不在这里,核心也不该持有它的凭据。
 */
export const VENUE_STREAMS: readonly VenueStream[] = [
  binanceStream('binance', 'wss://data-stream.binance.vision'),
  binanceStream('binance-testnet', 'wss://stream.testnet.binance.vision'),
  binanceStream('binancefutures', 'wss://fstream.binance.com'),
  hyperliquidStream(),
];

/**
 * 按 venue id 找推送描述。
 * @param id - venue id。
 * @param streams - 候选描述;缺省用 {@link VENUE_STREAMS}。
 * @returns 描述,或 undefined(这个源只走轮询)。
 */
export function streamOf(id: string, streams: readonly VenueStream[] = VENUE_STREAMS): VenueStream | undefined {
  return streams.find((stream) => stream.id === id);
}

/**
 * 把一帧原始数据解成 K 线。
 *
 * 解帧失败(文本、坏 JSON、二进制)只返回空数组:一帧坏数据不该把整条推送判死。
 * @param stream - venue 描述。
 * @param raw - socket 收到的 `data`。
 * @returns 最多一根 K 线。
 */
export function decodeFrame(stream: VenueStream, raw: unknown): StreamBar[] {
  if (raw === null || raw === undefined) return [];
  let payload: unknown = raw;
  if (typeof raw === 'string' || raw instanceof Uint8Array) {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    try {
      payload = JSON.parse(text);
    } catch {
      return [];
    }
  }
  return stream.parse(payload);
}
