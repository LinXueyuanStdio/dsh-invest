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
  /** 交易时段；轮询回退要把它带进 `FeedQuery`，WS 频道本身不区分。 */
  readonly session?: 'regular' | 'extended';
}

/**
 * 一个 venue 的推送描述。
 *
 * `subscribe` 只给 URL 不自带频道的交易所;连上后把返回值原样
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

/** 交易标的 → 交易所 ticker(与价格轮询同一条规则)。 */
export function tickerOf(ticker: string): string {
  return ticker.replace(/[^A-Za-z0-9]/gu, '').toUpperCase();
}

/**
 * 核心自带的推送描述。
 *
 * 微内核之后为空:每个交易所的频道描述随它的数据源插件走,经 `investSources`
 * 合并进 `streamOf` 的候选表。
 */
export const VENUE_STREAMS: readonly VenueStream[] = [];

/**
 * 按 venue id 找推送描述。
 * @param id - venue id。
 * @param streams - 候选描述;缺省用 {@link VENUE_STREAMS}。
 * @returns 描述,或 undefined(这个源只走轮询)。
 */
export function streamOf(id: string, streams: readonly VenueStream[] = VENUE_STREAMS): VenueStream | undefined {
  const exact = streams.find((stream) => stream.id === id);
  if (exact !== undefined) return exact;
  /*
   * 派生源(`<venue>_spot_<连接>` / `<venue>_perp_<连接>`)是同一个上游的多个身份,
   * 频道 URL 与产品无关。按最长 id 前缀回退,插件不需要为每条连接再注册一份描述。
   * 只认 `_` 边界,避免 `binance` 误吃 `binancefutures` 之外的前缀。
   */
  let best: VenueStream | undefined;
  for (const stream of streams) {
    if (!id.startsWith(`${stream.id}_`)) continue;
    if (best === undefined || stream.id.length > best.id.length) best = stream;
  }
  return best;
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
