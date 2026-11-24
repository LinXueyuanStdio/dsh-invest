/**
 * 浏览器侧的行情推送连接：页面唯一 WS 的 **series 门面**。
 *
 * 连接、重连退避、订阅重放、状态与 dataset 订阅都在
 * [`../data-stream.ts`](../data-stream.ts)：一个页面一条 socket。这里只保留图表
 * 适配器原本的公开 API，让调用点不用跟着迁移 —— 也**不要**在这里再建一条连接，
 * 否则一张图加一张卡片就会在同一个页面上开出两条上游连接。
 *
 * 生命周期分两层:
 *  - `createMarketStream()` 造的门面**拥有**自己的连接（测试/嵌入用法）,
 *    `dispose()` 会连那条连接一起关掉 —— 与迁移前一致；
 *  - `sharedMarketStream()` 只是页面共享连接上的一个视图。它的 `dispose()` /
 *    `resetSharedMarketStream()` **只释放本门面自己的 series 订阅**，不处置页面
 *    `DataStream`：图表释放自己不该把同一页面里 dataset 卡片的推送一起断掉。
 *    页面的收口归装配方（`sharedDataStream().dispose()`）。
 *
 * 因为页面连接可能先被装配方收口（测试里 `resetSharedDataStream()` 就会），门面
 * **动态解析**当前单例而不是在构造时抓住一个实例；否则页面重建之后，手里的门面会
 * 永远订阅到一条已销毁的连接（静默 no-op）。
 *
 * @module dsh-invest/client/chart/market-stream
 */

import type { OHLCV } from '@luxalgo/vela';
import {
  createDataStream,
  hubStreamUrl,
  sharedDataStream,
  type BookHandler,
  type BookQuery,
  type DataSocketLike,
  type DataStream,
  type DataStreamOptions,
  type SeriesErrorHandler,
  type SeriesQuery,
  type TickerHandler,
  type TickerQuery,
  type TradeHandler,
  type TradeQuery,
  type MarkPriceQuery,
  type MarkPriceHandler,
  type FundingRateQuery,
  type FundingRateHandler,
  type LiquidationQuery,
  type LiquidationHandler,
  type BidsAsksQuery,
  type BidsAsksHandler,
  type PrivateQuery,
  type BalanceHandler,
  type OrderHandler,
  type PositionHandler,
  type MyTradeHandler,
} from '../data-stream.ts';

import { muxMarketPort, type MarketPort } from '../mux/port.ts';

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
  /**
   * 订阅一份盘口快照；与 K 线共用页面连接与 Hub 的 `orderbook` 通道。
   * @param query - 标的；周期不属于盘口身份。
   * @param onBook - 每次完整快照。
   * @param onError - 宿主明确拒绝这条订阅时调用一次。
   */
  subscribeBook(query: BookQuery, onBook: BookHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅实时报价；与 K 线共用页面连接与 Hub 的 `ticker` 通道。 */
  subscribeTicker(query: TickerQuery, onTicker: TickerHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅逐笔成交；与 K 线共用页面连接与 Hub 的 `trades` 通道。 */
  subscribeTrades(query: TradeQuery, onTrade: TradeHandler, onError?: SeriesErrorHandler): () => void;
  subscribeMarkPrice(query: MarkPriceQuery, onPrice: MarkPriceHandler, onError?: SeriesErrorHandler): () => void;
  subscribeFundingRate(query: FundingRateQuery, onRate: FundingRateHandler, onError?: SeriesErrorHandler): () => void;
  subscribeLiquidations(query: LiquidationQuery, onLiquidation: LiquidationHandler, onError?: SeriesErrorHandler): () => void;
  subscribeBidsAsks(query: BidsAsksQuery, onQuote: BidsAsksHandler, onError?: SeriesErrorHandler): () => void;
  subscribeBalance(query: PrivateQuery, onBalance: BalanceHandler, onError?: SeriesErrorHandler): () => void;
  subscribeOrders(query: PrivateQuery, onOrder: OrderHandler, onError?: SeriesErrorHandler): () => void;
  subscribePositions(query: PrivateQuery, onPosition: PositionHandler, onError?: SeriesErrorHandler): () => void;
  subscribeMyTrades(query: PrivateQuery, onTrade: MyTradeHandler, onError?: SeriesErrorHandler): () => void;
  /** 连接状态变化;立即回调一次当前值。 */
  onStatus(callback: (connected: boolean) => void): () => void;
  /** 此刻连接是否打开。 */
  readonly connected: boolean;
  /**
   * 释放本门面自己的 series 订阅。
   *
   * 共享门面**不关闭**页面连接；`createMarketStream()` 造的门面会顺带关掉它自己
   * 拥有的连接（迁移前的语义）。
   */
  dispose(): void;
}

/** 构造选项（与 `DataStreamOptions` 相同）。 */
export type MarketStreamOptions = DataStreamOptions;

/**
 * 把一个「取当前页面连接」的解析器收成行情门面。
 * @param resolve - 每次调用都返回**当下**的页面连接。
 * @param onRelease - `dispose()` 末尾的钩子（单例用它摘掉自己；不处置页面连接）。
 * @returns 行情推送面。
 */
function facadeOf(resolve: () => MarketPort, onRelease: () => void): MarketStream {
  const subscriptions = new Set<() => void>();
  const statusOffs = new Set<() => void>();
  let disposed = false;

  return {
    subscribe(query, onBar, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeSeries(query, onBar, onError);
      const stop = (): void => {
        // 只退一次；真正要调的是底层的退订，不是这个包装函数自己。
        if (!subscriptions.delete(stop)) return;
        off();
      };
      subscriptions.add(stop);
      return stop;
    },
    subscribeBook(query, onBook, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeBook(query, onBook, onError);
      const stop = (): void => {
        if (!subscriptions.delete(stop)) return;
        off();
      };
      subscriptions.add(stop);
      return stop;
    },
    subscribeTicker(query, onTicker, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeTicker(query, onTicker, onError);
      const stop = (): void => {
        if (!subscriptions.delete(stop)) return;
        off();
      };
      subscriptions.add(stop);
      return stop;
    },
    subscribeTrades(query, onTrade, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeTrades(query, onTrade, onError);
      const stop = (): void => {
        if (!subscriptions.delete(stop)) return;
        off();
      };
      subscriptions.add(stop);
      return stop;
    },
    subscribeMarkPrice(query, onPrice, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeMarkPrice(query, onPrice, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeFundingRate(query, onRate, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeFundingRate(query, onRate, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeLiquidations(query, onLiquidation, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeLiquidations(query, onLiquidation, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeBidsAsks(query, onQuote, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeBidsAsks(query, onQuote, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeBalance(query, onBalance, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeBalance(query, onBalance, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeOrders(query, onOrder, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeOrders(query, onOrder, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribePositions(query, onPosition, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribePositions(query, onPosition, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    subscribeMyTrades(query, onTrade, onError) {
      if (disposed) return () => {};
      const off = resolve().subscribeMyTrades(query, onTrade, onError);
      const stop = (): void => { if (subscriptions.delete(stop)) off(); };
      subscriptions.add(stop);
      return stop;
    },
    onStatus(callback) {
      if (disposed) {
        callback(false);
        return () => {};
      }
      const off = resolve().onStatus(callback);
      const stop = (): void => {
        if (!statusOffs.delete(stop)) return;
        off();
      };
      statusOffs.add(stop);
      return stop;
    },
    get connected() {
      return disposed ? false : resolve().connected;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const stop of [...subscriptions]) stop();
      for (const stop of [...statusOffs]) stop();
      onRelease();
    },
  };
}

/**
 * 造一条行情推送连接（独立的 `DataStream`，测试与嵌入用法）。
 * @param options - 端点、socket 实现与重连参数。
 * @returns 推送面。
 */
export function createMarketStream(options: MarketStreamOptions): MarketStream {
  const stream = createDataStream(options);
  // 门面拥有这条连接：释放完自己的订阅后再关掉它（迁移前的 dispose 语义）。
  return facadeOf(() => stream, () => stream.dispose());
}

/** 页面级单例(所有图表适配器共用一条连接)。 */
let shared: MarketStream | undefined;

/**
 * 取页面级行情推送面(懒建，动态复用页面唯一的 `DataStream`)。
 * @returns 单例。
 */
export function sharedMarketStream(): MarketStream {
  if (shared === undefined) {
    // 有 mux 端口就走在它上面（一条页面 socket）；否则回退旧数据面。
    const created = facadeOf(() => muxMarketPort() ?? sharedDataStream(), () => {
      if (shared === created) shared = undefined;
    });
    shared = created;
  }
  return shared;
}

/** 丢掉行情门面单例(测试用;不处置页面连接)。 */
export function resetSharedMarketStream(): void {
  shared?.dispose();
  shared = undefined;
}

export { hubStreamUrl };
