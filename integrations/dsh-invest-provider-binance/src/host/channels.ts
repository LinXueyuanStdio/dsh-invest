/**
 * Binance 现货 / 测试网 / 永续的 WebSocket 推送描述。
 *
 * 与 `venue.ts` 同一条纪律:核心只保留 Hub 的 `ConnectionDriver`；频道怎么拼、帧怎么读留在本包。
 *
 * @module dsh-invest-provider-binance/host/channels
 */

import type { FeedBar } from 'dsh-invest';
import { upstreamSymbolOf } from '../shared/market.ts';

/** Binance 自己的频道描述（本包的建连素材）。 */
export interface BinanceStream {
  readonly id: string;
  /** WebSocket origin（不含 `/stream`）。 */
  readonly origin: string;
  /** 频道路径前缀；现货/永续都是 `/ws`。 */
  readonly path: string;
  /** kline 帧里成交量字段：COIN-M 是 `q`，其余是 `v`。 */
  readonly volumeField: 'v' | 'q';
  url(query: { readonly ticker: string; readonly timeframe: string }): string | undefined;
  parse(payload: unknown): StreamBar[];
  readonly batch?: {
    channel(query: { readonly ticker: string; readonly timeframe: string }): string | undefined;
    url(channels: readonly string[]): string | undefined;
    subscribe(channels: readonly string[]): unknown;
    unsubscribe(channels: readonly string[]): unknown;
    channelOf(payload: unknown): string | undefined;
  };
}

/** 上游帧解析结果(与核心 `StreamBar` 同形)。 */
export interface StreamBar {
  readonly bar: FeedBar;
  readonly closed?: boolean;
}

/** Binance 周期映射(Vela 分钟写法 → Binance interval)。 */
const BINANCE_STREAM_INTERVALS: Record<string, string> = {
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

/** 契约周期 → Binance interval；不支持时 undefined。 */
export function binanceIntervalOf(timeframe: string): string | undefined {
  return BINANCE_STREAM_INTERVALS[timeframe];
}

/** 有限数;字符串数字也认。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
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
 * `BTC/USDT` / `BINANCE:BTCUSDT` → `BTCUSDT`（现货与 USDⓈ-M 的频道名只认这种写法）。
 *
 * COIN-M **不能**用它：`BTCUSD_PERP` 的下划线是频道名的一部分，删掉就会订到
 * 一个不存在的流（上游不回帧，图上却只表现为「最新价不动」）。
 * @param ticker - 行情面 ticker。
 * @returns 频道名里的 symbol 段。
 */
function tickerOf(ticker: string): string {
  return ticker
    .replace(/^[^:]*:/, '')
    .replace(/[^A-Za-z0-9]/gu, '')
    .toUpperCase();
}

/** 频道名里的 symbol：上游写法的小写（现货 `btcusdt`、币本位 `btcusd_perp`）。 */
function channelTickerOf(ticker: string): string {
  return upstreamSymbolOf(ticker).toLowerCase();
}

/**
 * 读 Binance 的 kline 帧。
 *
 * 单个流是 `{e:'kline',k:{…}}`;组合流多包一层 `{stream,data}`。`x` 是上游
 * 自己的「这根已收盘」,比按时间猜可靠。
 */
export function parseBinanceFrame(payload: unknown, volumeField: 'v' | 'q' = 'v'): StreamBar[] {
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
  const volume = numberOf(k[volumeField]);
  return [{
    bar: { time, open, high, low, close, ...(volume === undefined ? {} : { volume }) },
    closed: k['x'] === true,
  }];
}

/**
 * 造一个 Binance 现货/永续的推送描述。
 * @param id - venue id。
 * @param origin - WebSocket origin(不含 `/ws`)。
 * @param path - 频道路径前缀;现货与永续都是 `/ws`。
 */
export function binanceStream(
  id: string,
  origin: string,
  path = '/ws',
  channelTicker: (ticker: string) => string = channelTickerOf,
  volumeField: 'v' | 'q' = 'v',
): BinanceStream {
  /** 一条 kline 频道的名字(不含 URL);周期不支持时 undefined。 */
  const klineChannel = (query: { readonly ticker: string; readonly timeframe: string }): string | undefined => {
    const interval = BINANCE_STREAM_INTERVALS[query.timeframe];
    if (interval === undefined) return undefined;
    return `${channelTicker(query.ticker)}@kline_${interval}`;
  };
  return {
    id,
    origin,
    path,
    volumeField,
    url(query) {
      const channel = klineChannel(query);
      if (channel === undefined) return undefined;
      return `${origin}${path}/${channel}`;
    },
    parse: (payload) => parseBinanceFrame(payload, volumeField),
    /*
     * 合并流:一条连接装多条频道。即使只有一条频道也走 `/stream?streams=`,
     * 否则第二条频道进来就只能重连,而重连会把第一条也断掉。
     * 控制帧的 id 只用于对照上游回复,本地没有任何状态依赖它。
     */
    batch: {
      channel: klineChannel,
      url(channels) {
        if (channels.length === 0) return undefined;
        return `${origin}/stream?streams=${channels.join('/')}`;
      },
      subscribe(channels) {
        return { method: 'SUBSCRIBE', params: channels, id: nextControlId() };
      },
      unsubscribe(channels) {
        return { method: 'UNSUBSCRIBE', params: channels, id: nextControlId() };
      },
      channelOf(payload) {
        // 合并帧多包一层 `{ stream, data }`;裸帧与控制回复都没有 `stream`。
        const name = recordOf(payload)?.['stream'];
        return typeof name === 'string' && name !== '' ? name : undefined;
      },
    },
  };
}

/** 控制帧的 id:模块级单调自增,只用于对照上游回复。 */
let controlId = 0;

/** 下一个控制帧 id。 */
function nextControlId(): number {
  controlId += 1;
  return controlId;
}

/**
 * 三个上游的推送描述。
 *
 * 现货与 USDⓈ-M 属于同一个 `binance` 身份，但仍是两个 WebSocket origin；
 * 合并切面按市场挑其中一个。`id` 只是连接标签（错误信息里指认是哪一侧），
 * 不是 venue id。
 */
export function binanceStreams(): {
  readonly spot: BinanceStream;
  readonly futures: BinanceStream;
  readonly coinm: BinanceStream;
  readonly testnet: BinanceStream;
} {
  return {
    spot: binanceStream('binance', 'wss://data-stream.binance.vision'),
    futures: binanceStream('binance-usdm', 'wss://fstream.binance.com'),
    /*
     * COIN-M 的 kline 帧里 `v` 是**张数**、`q` 才是币量（与 REST 的第 6/8 列同义）。
     * 用 `v` 会让最新一根的 volume 比历史大三个数量级，而界面只表现为「成交量跳变」。
     */
    coinm: binanceStream('binance-coinm', 'wss://dstream.binance.com', '/ws', channelTickerOf, 'q'),
    testnet: binanceStream('binance-testnet', 'wss://stream.testnet.binance.vision'),
  };
}
