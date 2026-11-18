/**
 * 浏览器侧的行情推送连接：页面唯一 WS 的 **series 门面**。
 *
 * 连接、重连退避、订阅重放、状态与 dataset 订阅都在
 * [`../data-stream.ts`](../data-stream.ts)：一个页面一条 socket。这里只保留图表
 * 适配器原本的公开 API，让调用点不用跟着迁移 —— 也**不要**在这里再建一条连接，
 * 否则一张图加一张卡片就会在同一个页面上开出两条上游连接。
 *
 * `sharedMarketStream()` 复用 `sharedDataStream()` 的同一条连接；`dispose()` 的语义
 * 与迁移前一致：关掉那条连接、之后不再重连（页面级连接因此一起收口）。
 *
 * @module dsh-invest/client/chart/market-stream
 */

import type { OHLCV } from '@luxalgo/vela';
import {
  createDataStream,
  hubStreamUrl,
  sharedDataStream,
  type DataSocketLike,
  type DataStream,
  type DataStreamOptions,
  type SeriesQuery,
} from '../data-stream.ts';

export type MarketSocketLike = DataSocketLike;

/** 一次订阅的查询（与 `DataStream` 的 series 查询同形）。 */
export type MarketStreamQuery = SeriesQuery;

/** 客户端推送面。 */
export interface MarketStream {
  /**
   * 订阅一条 `(venue, ticker, timeframe)`;返回退订。
   * @param query - 标的与周期。
   * @param onBar - 每根形成中/刚收盘的 K 线(北京时间与宿主一致,epoch ms)。
   * @param onError - 宿主明确拒绝这条订阅时(源不可用/参数不合法)调用一次。
   */
  subscribe(
    query: MarketStreamQuery,
    onBar: (bar: OHLCV) => void,
    onError?: (code: string, message: string) => void,
  ): () => void;
  /** 连接状态变化;立即回调一次当前值。 */
  onStatus(callback: (connected: boolean) => void): () => void;
  /** 此刻连接是否打开。 */
  readonly connected: boolean;
  /** 关连接并清所有定时器;之后不再重连。 */
  dispose(): void;
}

/** 构造选项（与 `DataStreamOptions` 相同）。 */
export type MarketStreamOptions = DataStreamOptions;

/**
 * 把一条 `DataStream` 收成行情门面。
 * @param stream - 承载连接的数据面。
 * @param onDispose - 门面销毁后的钩子（单例用它摘掉自己）。
 * @returns 行情推送面。
 */
function facadeOf(stream: DataStream, onDispose: () => void): MarketStream {
  return {
    subscribe(query, onBar, onError) {
      return stream.subscribeSeries(query, onBar, onError);
    },
    onStatus(callback) {
      return stream.onStatus(callback);
    },
    get connected() {
      return stream.connected;
    },
    dispose() {
      stream.dispose();
      onDispose();
    },
  };
}

/**
 * 造一条行情推送连接（独立的 `DataStream`，测试与嵌入用法）。
 * @param options - 端点、socket 实现与重连参数。
 * @returns 推送面。
 */
export function createMarketStream(options: MarketStreamOptions): MarketStream {
  return facadeOf(createDataStream(options), () => {});
}

/** 页面级单例(所有图表适配器共用一条连接)。 */
let shared: MarketStream | undefined;

/**
 * 取页面级行情推送面(懒建，复用页面唯一的 `DataStream`)。
 * @returns 单例。
 */
export function sharedMarketStream(): MarketStream {
  if (shared === undefined) {
    const created = facadeOf(sharedDataStream(), () => {
      if (shared === created) shared = undefined;
    });
    shared = created;
  }
  return shared;
}

/** 丢掉单例(测试用;生产不需要)。 */
export function resetSharedMarketStream(): void {
  shared?.dispose();
  shared = undefined;
}

export { hubStreamUrl };
