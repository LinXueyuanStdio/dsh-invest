/**
 * 页面唯一 WS：行情 series 与 discovery dataset 共用一条连接。
 *
 * 为什么不是每条订阅一个 WebSocket：HTTP/1.1 下同一 origin 的并发连接是有上限的，
 * 一张 4 格布局就是 4 条订阅；多标签页更糟。dataset 卡片再各来一条，页面的连接数
 * 会随卡片数线性增长。所以这里**一个页面一条连接**，订阅在帧里用 `id` 区分。
 *
 * 两种订阅靠 `kind` 区分，`id` 前缀也不同（`m` / `d`）：宿主侧 id 账是连接级共用的，
 * 同一条 socket 上一个前缀撞号会让一条订阅覆盖另一条。
 *
 * 四条约束（前三条继承自行情推送，第四条是 dataset 才有的）:
 *  1. **连不上要能被上层看见**。宿主没有 `registerUpgrade`、WS 被中间层拦掉、
 *     页面还没拿到会话 —— 这些都不是"永远等下去"的理由:provider 收到
 *     `connected === false` 就回退自己的轮询,连上后再停。
 *  2. **重连必须重订阅**。宿主侧的订阅是连接级的,断线即拆;重连后要按当前订阅集
 *     重发一遍,否则图/卡片会安静地停在断线那一刻。
 *  3. **会话在连接时读**,不在这里缓存:`hello` 帧里的会话 id 是宿主解析工作区的
 *     唯一线索,而它可能在首次订阅之后才到(`session.ts` 的模块持有者)。
 *  4. **dataset 的旧数据要能说成旧**。`frame.stale` 是宿主给的唯一线索,丢了它等于
 *     把「上游没刷新成功」说成「刚拿到」。
 *  5. **两种订阅的状态不能混用**。行情的 `status` 帧驱动页面 `connected`/`status`
 *     （图表靠它回退轮询）；dataset 的 `status` 帧只改那条订阅自己的句柄 ——
 *     一张卡片的上游故障不该把整页行情判成不可用。
 *
 * @module dsh-invest/client/data-stream
 */

import type { OHLCV } from '@luxalgo/vela';
import type { ContractSpec, MarketFamily } from '../shared/invest/identity.ts';
import type { DatasetEvent } from '../shared/invest/dataset.ts';
import type { DepthSnapshot } from '../shared/detail.ts';
import type { StreamBalance, StreamBidAsk, StreamFundingRate, StreamLiquidation, StreamMarkPrice, StreamMyTrade, StreamOrder, StreamPosition, StreamTicker, StreamTrade } from '../shared/invest/stream.ts';
import { timeframeOfVela } from '../shared/invest/timeframe.ts';
import type { Timeframe } from '../shared/invest/timeframe.ts';
import { dataError, type DataError, type DataErrorCode } from '../shared/market/result.ts';
import { getSessionId } from './session.ts';
import { wsUrlOf } from './ws-url.ts';
import { carrierSocketImpl } from './ws-carrier.ts';

/**
 * 页面连接的状态。
 *
 * `retrying` 与 `down` 都让 `connected` 为 false：区分它们是为了让卡片能说
 * 「正在重连」还是「上游不可用」，而不是让上层换一套轮询策略。
 */
export type StreamStatus = 'live' | 'retrying' | 'down';

/** 浏览器 `WebSocket` 的最小面(测试注入替身)。 */
export interface DataSocketLike {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void;
  send(data: string): void;
  close(): void;
}

/** 一次行情订阅的查询。字段含义见宿主 Hub 的 subscribe 帧。 */
export interface SeriesQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly timeframe: string;
  /** 交易时段；缺省 = `regular`。宿主按它分开上游订阅。 */
  readonly session?: 'regular' | 'extended';
  /** Hub 协议要的市场族；缺省 `spot`。来自 `venue-market.ts` 的市场键推导。 */
  readonly family?: MarketFamily;
  /** 合约条款（linear/inverse 与结算币）；`perp`/`future`/`option` 才有。 */
  readonly contract?: ContractSpec;
}

/** 非 bars 推送（盘口/报价/成交）的公共查询；周期不属于它们的订阅身份。 */
export interface PushQuery {
  readonly venue: string;
  readonly ticker: string;
  /** 交易时段；缺省 = `regular`。 */
  readonly session?: 'regular' | 'extended';
  readonly family?: MarketFamily;
  readonly contract?: ContractSpec;
}

/** 一次盘口订阅的查询。 */
export interface BookQuery extends PushQuery {
  /** 盘口档数；宿主按源的实际能力处理，缺省由源决定。 */
  readonly depth?: number;
}

/** 一次实时报价订阅的查询。 */
export type TickerQuery = PushQuery;
/** 一次逐笔成交订阅的查询。 */
export type TradeQuery = PushQuery;
/** 标记价 / 资金费率 / 最优买卖档的查询。 */
export type MarkPriceQuery = PushQuery;
export type FundingRateQuery = PushQuery;
export type BidsAsksQuery = PushQuery;
/** 全市场强平没有标的；服务端用 `*` 当身份。 */
export interface LiquidationQuery {
  readonly venue: string;
  readonly session?: 'regular' | 'extended';
  readonly family?: MarketFamily;
  readonly contract?: ContractSpec;
}

/** 私有流查询；`credentialRef` 是连接 id（或 `testnet:<id>`），不是密钥。 */
export interface PrivateQuery {
  readonly venue: string;
  readonly credentialRef: string;
  /** 订单/持仓/成交的标的；缺省 `*` = 该账户全部。 */
  readonly ticker?: string;
  readonly session?: 'regular' | 'extended';
  readonly family?: MarketFamily;
  readonly contract?: ContractSpec;
}

/** 一条 dataset 订阅的句柄：`stop` 之后句柄失效，`refresh` 不再发帧。 */
export interface DatasetStreamHandle {
  /** 退订（发 `unsubscribe`）；幂等。 */
  stop(): void;
  /** 让宿主重读一次上游；连接没开时丢弃（重连会重放订阅，不必补发）。 */
  refresh(): void;
  /**
   * 这条订阅自己的状态变化；立即回调一次当前值。
   *
   * 与页面级 `onStatus` 刻意分开：一张卡片的上游 `down` 不该让整页的图表回退轮询，
   * 反之页面的 `retrying` 也不代表这份数据一定是旧的。
   */
  onStatus(callback: (status: StreamStatus) => void): () => void;
  /** 此刻这条订阅的状态；`stop()` 之后是 `down`。 */
  readonly status: StreamStatus;
}

/** 行情帧的处理器：每根形成中/刚收盘的 K 线（epoch ms，与宿主一致）。 */
export type SeriesBarHandler = (bar: OHLCV) => void;
/** 盘口快照的处理器：每次都是完整五档（源的档数不足时数组更短，不补 0）。 */
export type BookHandler = (book: DepthSnapshot) => void;
/** 实时报价的处理器。 */
export type TickerHandler = (ticker: StreamTicker) => void;
/** 逐笔成交的处理器：一次一笔。 */
export type TradeHandler = (trade: StreamTrade) => void;
export type MarkPriceHandler = (price: StreamMarkPrice) => void;
export type FundingRateHandler = (rate: StreamFundingRate) => void;
export type LiquidationHandler = (liquidation: StreamLiquidation) => void;
export type BidsAsksHandler = (quote: StreamBidAsk) => void;
export type BalanceHandler = (balance: StreamBalance) => void;
export type OrderHandler = (order: StreamOrder) => void;
export type PositionHandler = (position: StreamPosition) => void;
export type MyTradeHandler = (trade: StreamMyTrade) => void;

/**
 * 行情订阅被宿主明确拒绝时调用一次。
 *
 * 保留 `(code, message)` 而不是折成 `DataError`：行情路径的失败文案由图表的状态行
 * 自己决定，改成对象会改掉 `market-stream.ts` 的既有语义。
 */
export type SeriesErrorHandler = (code: string, message: string) => void;

/** dataset 帧的处理器。 */
export type DatasetDataHandler = (event: DatasetEvent) => void;

/** dataset 订阅失败时调用一次。 */
export type DatasetErrorHandler = (error: DataError) => void;

/** 页面级推送面：一条 socket，两种订阅。 */
export interface DataStream {
  /**
   * 订阅一条行情 `(venue, ticker, timeframe)`;返回退订。
   * @param query - 标的与周期。
   * @param onBar - 每根形成中/刚收盘的 K 线。
   * @param onError - 宿主明确拒绝这条订阅时(源不可用/参数不合法)调用一次。
   * @returns 退订函数。
   */
  subscribeSeries(query: SeriesQuery, onBar: SeriesBarHandler, onError?: SeriesErrorHandler): () => void;
  /**
   * 订阅一份盘口快照；与 K 线共用同一条页面连接与 Hub 的 `orderbook` 通道。
   * @param query - 标的（周期由宿主归一，不进订阅身份）。
   * @param onBook - 每次完整快照；不是增量。
   * @param onError - 宿主明确拒绝这条订阅时调用一次。
   * @returns 退订函数。
   */
  subscribeBook(query: BookQuery, onBook: BookHandler, onError?: SeriesErrorHandler): () => void;
  /**
   * 订阅实时报价；与 K 线共用同一条页面连接与 Hub 的 `ticker` 通道。
   * @param query - 标的。
   * @param onTicker - 每次上游报价快照。
   * @param onError - 宿主明确拒绝这条订阅时调用一次。
   * @returns 退订函数。
   */
  subscribeTicker(query: TickerQuery, onTicker: TickerHandler, onError?: SeriesErrorHandler): () => void;
  /**
   * 订阅逐笔成交；与 K 线共用同一条页面连接与 Hub 的 `trades` 通道。
   * @param query - 标的。
   * @param onTrade - 每笔成交（源一次回多笔时逐笔回调）。
   * @param onError - 宿主明确拒绝这条订阅时调用一次。
   * @returns 退订函数。
   */
  subscribeTrades(query: TradeQuery, onTrade: TradeHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅标记价（衍生品）。 */
  subscribeMarkPrice(query: MarkPriceQuery, onPrice: MarkPriceHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅资金费率（衍生品）。 */
  subscribeFundingRate(query: FundingRateQuery, onRate: FundingRateHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅全市场强平；服务端按 venue 收一条流。 */
  subscribeLiquidations(query: LiquidationQuery, onLiquidation: LiquidationHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅最优买卖档。 */
  subscribeBidsAsks(query: BidsAsksQuery, onQuote: BidsAsksHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅账户余额（私有流）。 */
  subscribeBalance(query: PrivateQuery, onBalance: BalanceHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅账户订单（私有流）。 */
  subscribeOrders(query: PrivateQuery, onOrder: OrderHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅账户持仓（私有流）。 */
  subscribePositions(query: PrivateQuery, onPosition: PositionHandler, onError?: SeriesErrorHandler): () => void;
  /** 订阅账户成交（私有流）。 */
  subscribeMyTrades(query: PrivateQuery, onTrade: MyTradeHandler, onError?: SeriesErrorHandler): () => void;
  /**
   * 订阅一份 dataset;返回可以 `stop` / `refresh` 的句柄。
   * @param dataset - `<plugin>:<local>` 形状的 dataset id。
   * @param params - 参数；由宿主规范化，这里原样放进订阅帧。
   * @param onData - 每帧数据；`stale` 表示上游这次没刷新成功。
   * @param onError - 宿主拒绝这条订阅时调用一次。
   * @returns 订阅句柄。
   */
  subscribeDataset(
    dataset: string,
    params: unknown,
    onData: DatasetDataHandler,
    onError?: DatasetErrorHandler,
  ): DatasetStreamHandle;
  /** 连接状态变化;立即回调一次当前值。 */
  onStatus(callback: (connected: boolean) => void): () => void;
  /** 此刻连接是否打开且上游可用。 */
  readonly connected: boolean;
  /**
   * 此刻页面的状态。
   *
   * `connected` 只能回答「能不能推」，这里额外区分「正在重连」与「已经断了」。
   * **只有行情的 `status` 帧会驱动它**；dataset 的状态在各自句柄上（见
   * {@link DatasetStreamHandle.status}），一张卡片的上游故障不该让图表回退轮询。
   */
  readonly status: StreamStatus;
  /** 关连接并清所有定时器;之后不再重连。 */
  dispose(): void;
}

/** 构造选项。 */
export interface DataStreamOptions {
  /** 端点;**函数**形式是为了每次(重)连都读当时的会话 id。 */
  readonly url: () => string;
  /** 可注入的 socket 实现(测试用替身)。 */
  readonly WebSocketImpl?: new (url: string) => DataSocketLike;
  /** 重连参数;缺省 500 ms → 30 s,±20% 抖动。 */
  readonly reconnect?: { baseMs?: number; maxMs?: number; jitter?: number };
  /**
   * `dispose()` 之后的钩子。
   *
   * 单例用它把自己从模块变量上摘掉：否则 `sharedDataStream()` 会继续返回一个
   * 已销毁的实例（`disposed` 之后不再建连接），页面从此永远拿不到推送。
   */
  readonly onDispose?: () => void;
}

/** 两种订阅共用的重试账。 */
interface SubBase {
  /** 这条订阅自己失败后已经重试过几次（每拿到一帧就清零）。 */
  attempts: number;
  /** 单条订阅的退避重订定时器；退订/断线/销毁都要清掉。 */
  retryTimer?: ReturnType<typeof setTimeout>;
}

/** 一条行情订阅。 */
interface SeriesSub extends SubBase {
  readonly kind: 'market';
  readonly query: SeriesQuery;
  readonly onBar: SeriesBarHandler;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 一条盘口订阅；与 K 线共用页面连接，但帧形状与状态语义不同。 */
interface BookSub extends SubBase {
  readonly kind: 'book';
  readonly query: BookQuery;
  readonly onBook: BookHandler;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 一条实时报价订阅。 */
interface TickerSub extends SubBase {
  readonly kind: 'ticker';
  readonly query: TickerQuery;
  readonly onTicker: TickerHandler;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 一条逐笔成交订阅。 */
interface TradeSub extends SubBase {
  readonly kind: 'trades';
  readonly query: TradeQuery;
  readonly onTrade: TradeHandler;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 标记价 / 资金费率 / 强平 / 最优买卖档共用的订阅项。 */
type ExtraKind = 'markPrice' | 'fundingRate' | 'liquidations' | 'bidsAsks';
interface ExtraSub extends SubBase {
  readonly kind: ExtraKind;
  readonly query: PushQuery | LiquidationQuery;
  readonly onPayload: (payload: unknown) => void;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 私有流订阅项。 */
type PrivateKind = 'balance' | 'orders' | 'positions' | 'myTrades';
interface PrivateSub extends SubBase {
  readonly kind: PrivateKind;
  readonly query: PrivateQuery;
  readonly onPayload: (payload: unknown) => void;
  readonly onError: SeriesErrorHandler | undefined;
}

/** 一条 dataset 订阅。 */
interface DatasetSub extends SubBase {
  readonly kind: 'dataset';
  readonly dataset: string;
  readonly params: unknown;
  readonly onData: DatasetDataHandler;
  readonly onError: DatasetErrorHandler | undefined;
  /** 这条订阅自己的状态；只由它的 `status` 帧、`subscribed` ack 与断线驱动。 */
  state: StreamStatus;
  readonly statusListeners: Set<(status: StreamStatus) => void>;
}

/** 一条内部订阅。 */
type Sub = SeriesSub | BookSub | TickerSub | TradeSub | ExtraSub | PrivateSub | DatasetSub;

/** dataset 错误码的合法集合（`DataErrorCode` 的运行时投影）。 */
const DATASET_ERROR_CODES: readonly DataErrorCode[] = [
  'bad-request',
  'no-provider',
  'not-covered',
  'unconfigured',
  'rate-limited',
  'upstream-error',
  'malformed-source',
  'storage-unavailable',
  'not-implemented',
];

/**
 * 把 wire 上的错误码折成 `DataErrorCode`。
 *
 * 宿主对行情用 `bad-args`、对 dataset 用 `bad-request`；两者是同一个意思。
 * 未知码按可重试的 `upstream-error` 处理：把「不认识」说成「永远别试」等于让一次
 * 协议演进变成永久空白卡片。
 * @param code - 帧里的 `code`。
 * @returns 契约层错误码。
 */
function dataErrorCodeOf(code: unknown): DataErrorCode {
  if (code === 'bad-args') return 'bad-request';
  return DATASET_ERROR_CODES.find((one) => one === code) ?? 'upstream-error';
}

/** 订阅 id 的单调游标(同一页面内稳定)。 */
let lastId = 0;

/**
 * 造一条页面级推送连接。
 * @param options - 端点、socket 实现与重连参数。
 * @returns 推送面。
 */
export function createDataStream(options: DataStreamOptions): DataStream {
  const baseMs = options.reconnect?.baseMs ?? 500;
  const maxMs = options.reconnect?.maxMs ?? 30_000;
  const jitter = options.reconnect?.jitter ?? 0.2;
  const Impl = options.WebSocketImpl
    ?? (globalThis as { WebSocket?: new (url: string) => DataSocketLike }).WebSocket;

  const subs = new Map<string, Sub>();
  const statusListeners = new Set<(connected: boolean) => void>();
  let socket: DataSocketLike | undefined;
  let opened = false;
  /*
   * socket 打开 ≠ 上游可用：Hub 会在连接不断的情况下报 `retrying`/`down`。
   * 把它并进 `connected`，上层才能回退轮询；否则一张图会安静地停在断线那一刻，
   * 而 socket 明明是开的。
   */
  let upstreamState: StreamStatus = 'live';
  let disposed = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** 上一次通知出去的 `connected`；只在它真的变化时回调监听者。 */
  let notified = false;

  const isConnected = (): boolean => opened && upstreamState === 'live';

  const notify = (): void => {
    const next = isConnected();
    if (next === notified) return;
    notified = next;
    for (const listener of [...statusListeners]) listener(next);
  };

  /** 重连退避:指数 + 抖动(与动作通道同一套,避免整页在同一秒重连)。 */
  const scheduleReconnect = (): void => {
    if (disposed || timer !== undefined || Impl === undefined) return;
    const delay = Math.min(maxMs, baseMs * 2 ** attempts) * (1 + (Math.random() * 2 - 1) * jitter);
    attempts += 1;
    timer = setTimeout(() => {
      timer = undefined;
      connect();
    }, delay);
  };

  /** 发一帧;连接没开就丢掉(重连后会重订)。 */
  const sendFrame = (frame: unknown): void => {
    if (!opened || socket === undefined) return;
    try {
      socket.send(JSON.stringify(frame));
    } catch {
      // 发送失败按断线处理:close 事件会把状态收口并触发重连。
    }
  };

  /** 停掉一条订阅自己的重试定时器（幂等）。 */
  const clearSubRetry = (sub: Sub): void => {
    if (sub.retryTimer !== undefined) clearTimeout(sub.retryTimer);
    sub.retryTimer = undefined;
  };

  /**
   * 改一条 dataset 订阅自己的状态。
   *
   * 刻意**不碰**页面级 `upstreamState`：dataset 的上游失败（一张热榜卡片拉不到）
   * 不该把整页的行情推送判成不可用，否则图表会为一张卡片的故障回退轮询。
   * @param sub - 目标订阅。
   * @param status - 新状态。
   */
  const setDatasetStatus = (sub: DatasetSub, status: StreamStatus): void => {
    if (sub.state === status) return;
    sub.state = status;
    for (const listener of [...sub.statusListeners]) listener(status);
  };

  /**
   * 只给**这一条**订阅排退避重订。
   *
   * 以前任一 `upstream-error` 都关 socket：一条坏订阅会把整页的推送一起打断（其它
   * 标的被迫轮询）。现在连接保留，只把失败的那条重新 subscribe；连接本身断了时
   * 由 `drop` 的页面级重连按当前订阅集重发。
   */
  const retrySubscription = (id: string, sub: Sub): void => {
    if (disposed || sub.retryTimer !== undefined) return;
    const delay = Math.min(maxMs, baseMs * 2 ** sub.attempts) * (1 + (Math.random() * 2 - 1) * jitter);
    sub.attempts += 1;
    sub.retryTimer = setTimeout(() => {
      sub.retryTimer = undefined;
      if (disposed || subs.get(id) !== sub) return;
      if (!opened || socket === undefined) return;
      sendFrame(subscribeFrame(id, sub));
    }, delay);
  };

  /** 订阅帧：Hub 用 `op`，`id` 只在连接内复用。 */
  const subscribeFrame = (id: string, sub: Sub): unknown => {
    if (sub.kind === 'dataset') {
      return {
        op: 'subscribe',
        id,
        kind: 'dataset',
        dataset: sub.dataset,
        ...(sub.params === undefined ? {} : { params: sub.params }),
      };
    }
    if (sub.kind === 'book') {
      /*
       * 周期仍要发（Hub 的 subscribe 帧形状对两种通道统一），但盘口身份不含周期；
       * 宿主会把非 bars 折成同一档，所以这里固定 `1m`，不让图表周期把 topic 拆开。
       */
      return {
        op: 'subscribe',
        id,
        venue: sub.query.venue,
        family: sub.query.family ?? 'spot',
        ...(sub.query.contract === undefined ? {} : { contract: sub.query.contract }),
        symbol: sub.query.ticker,
        timeframe: '1m',
        channel: 'orderbook',
        ...(sub.query.depth === undefined ? {} : { depth: sub.query.depth }),
        ...(sub.query.session === undefined ? {} : { session: sub.query.session }),
      };
    }
    if (sub.kind === 'balance' || sub.kind === 'orders' || sub.kind === 'positions' || sub.kind === 'myTrades') {
      return {
        op: 'subscribe',
        id,
        venue: sub.query.venue,
        family: sub.query.family ?? 'spot',
        ...(sub.query.contract === undefined ? {} : { contract: sub.query.contract }),
        symbol: sub.query.ticker ?? '*',
        timeframe: '1m',
        channel: sub.kind,
        credential: sub.query.credentialRef,
        ...(sub.query.session === undefined ? {} : { session: sub.query.session }),
      };
    }
    if (sub.kind === 'markPrice' || sub.kind === 'fundingRate' || sub.kind === 'liquidations' || sub.kind === 'bidsAsks') {
      const ticker = sub.kind === 'liquidations' ? '*' : (sub.query as PushQuery).ticker;
      return {
        op: 'subscribe',
        id,
        venue: sub.query.venue,
        family: sub.query.family ?? 'spot',
        ...(sub.query.contract === undefined ? {} : { contract: sub.query.contract }),
        symbol: ticker,
        timeframe: '1m',
        channel: sub.kind,
        ...(sub.query.session === undefined ? {} : { session: sub.query.session }),
      };
    }
    if (sub.kind === 'ticker' || sub.kind === 'trades') {
      return {
        op: 'subscribe',
        id,
        venue: sub.query.venue,
        family: sub.query.family ?? 'spot',
        ...(sub.query.contract === undefined ? {} : { contract: sub.query.contract }),
        symbol: sub.query.ticker,
        timeframe: '1m',
        channel: sub.kind,
        ...(sub.query.session === undefined ? {} : { session: sub.query.session }),
      };
    }
    if (sub.kind !== 'market') return {};
    const timeframe = timeframeOfVela(sub.query.timeframe as Timeframe);
    return {
      op: 'subscribe',
      id,
      venue: sub.query.venue,
      family: sub.query.family ?? 'spot',
      ...(sub.query.contract === undefined ? {} : { contract: sub.query.contract }),
      symbol: sub.query.ticker,
      timeframe: timeframe ?? sub.query.timeframe,
      channel: 'bars',
      ...(sub.query.session === undefined ? {} : { session: sub.query.session }),
    };
  };
  const unsubscribeFrame = (id: string): unknown => ({ op: 'unsubscribe', id });

  /** 把一条数据集帧交给订阅者；缺 `asOf` 时用收到它的时刻兜底。 */
  const deliverDataset = (sub: DatasetSub, frame: Record<string, unknown>): void => {
    const asOf = typeof frame['asOf'] === 'number' && Number.isFinite(frame['asOf'])
      ? frame['asOf']
      : Date.now();
    const event: DatasetEvent = {
      data: frame['payload'],
      asOf,
      ...(frame['stale'] === true ? { stale: true } : {}),
      ...(typeof frame['source'] === 'string' ? { source: frame['source'] } : {}),
      ...(frame['degraded'] === true ? { degraded: true as const } : {}),
    };
    sub.onData(event);
  };

  /** Hub 帧：`{op:'frame', id, payload, closed?}` / `error` / `status`。 */
  const handleHubFrame = (raw: unknown): void => {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }
    const id = typeof frame['id'] === 'string' ? frame['id'] : undefined;
    if (id === undefined) return;
    const sub = subs.get(id);
    if (sub === undefined) return;
    if (frame['op'] === 'frame') {
      // 这条订阅已经恢复：退避计数清零，下一条错误从最短延迟重来。
      clearSubRetry(sub);
      sub.attempts = 0;
      if (sub.kind === 'dataset') {
        deliverDataset(sub, frame);
        return;
      }
      const payload = frame['payload'];
      if (typeof payload !== 'object' || payload === null) return;
      if (sub.kind === 'book') {
        sub.onBook(payload as DepthSnapshot);
        return;
      }
      if (sub.kind === 'ticker') {
        sub.onTicker(payload as StreamTicker);
        return;
      }
      if (sub.kind === 'trades') {
        sub.onTrade(payload as StreamTrade);
        return;
      }
      if (sub.kind === 'markPrice' || sub.kind === 'fundingRate' || sub.kind === 'liquidations' || sub.kind === 'bidsAsks'
        || sub.kind === 'balance' || sub.kind === 'orders' || sub.kind === 'positions' || sub.kind === 'myTrades') {
        sub.onPayload(payload);
        return;
      }
      if (sub.kind !== 'market') return;
      sub.onBar({ ...(payload as OHLCV) });
      return;
    }
    if (frame['op'] === 'subscribed') {
      clearSubRetry(sub);
      sub.attempts = 0;
      // dataset 的 ack 是「这条订阅已在上游挂上」的判据；行情仍由页面 open 代表。
      if (sub.kind === 'dataset') setDatasetStatus(sub, 'live');
      return;
    }
    if (frame['op'] === 'status') {
      const state = frame['state'];
      if (state !== 'live' && state !== 'retrying' && state !== 'down') return;
      if (sub.kind === 'dataset') {
        /*
         * dataset 的状态只属于这一条订阅：一张卡片的上游 down 不该把整页行情判成
         * 不可用（图表会因此回退轮询），反之页面重连也不代表这份数据过期。
         */
        setDatasetStatus(sub, state);
        return;
      }
      /*
       * 盘口/报价/成交各有自己的 slot（connKey 按通道分开），它们的 retrying
       * 不代表图表上游断了。页面级 `connected` 只由 bars 订阅驱动。
       */
      if (sub.kind !== 'market') return;
      /*
       * 行情的 status 是页面级的：`connected` 与 `status` 都由它驱动，图表靠它
       * 决定是否回退轮询。同一条 socket 上只有它允许触发页面状态变化。
       */
      if (state === upstreamState) return;
      upstreamState = state;
      notify();
      return;
    }
    if (frame['op'] === 'error') {
      const code = typeof frame['code'] === 'string' ? frame['code'] : 'upstream-error';
      const message = typeof frame['message'] === 'string' ? frame['message'] : '推送失败';
      if (sub.kind === 'dataset') {
        /*
         * dataset 的错误帧是订阅级的拒绝（参数/目录/hub 装配），重发同一个 id 不会
         * 变好；传输级恢复由页面重连按订阅集重放，不在这里退避。
         */
        sub.onError?.(dataError(dataErrorCodeOf(code), message));
        return;
      }
      sub.onError?.(code, message);
      /*
       * 传输级失败（上游不可用/限速）只给**这一条**订阅排退避重订：不关 socket，
       * 其它标的的推送不受影响。`not-covered`/`bad-args` 是永久错误，不重试。
       */
      if (code === 'upstream-error' || code === 'rate-limited') {
        retrySubscription(id, sub);
      }
    }
  };

  /** 打开(或重开)连接。 */
  const connect = (): void => {
    if (disposed || socket !== undefined || Impl === undefined) return;
    const url = options.url();
    if (url === '') return;
    let next: DataSocketLike;
    try {
      next = new Impl(url);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = next;
    next.addEventListener('open', () => {
      if (disposed || socket !== next) return;
      opened = true;
      upstreamState = 'live';
      attempts = 0;
      notify();
      // Hub 用会话 id 解析工作区（代理按工作区选）。socket 可能在会话就绪前
      // 就 open；先等会话，避免用默认工作区建出一条代理错误的连接。
      let waits = 0;
      const announce = (): void => {
        if (disposed || socket !== next) return;
        const sessionId = getSessionId();
        if (sessionId === undefined && waits < 8) {
          waits += 1;
          setTimeout(announce, 250);
          return;
        }
        sendFrame({ op: 'hello', sessionId });
        // 重连时两种订阅都按当前订阅集重放。
        for (const [id, sub] of subs) sendFrame(subscribeFrame(id, sub));
      };
      announce();
    });
    next.addEventListener('message', (event) => {
      if (disposed || socket !== next) return;
      handleHubFrame(event?.data);
    });
    const drop = (): void => {
      if (socket !== next) return;
      socket = undefined;
      opened = false;
      // 页面级重连会在 open 时按当前订阅集重发；单条退避定时器留着只会重复订阅。
      for (const sub of subs.values()) {
        clearSubRetry(sub);
        // dataset 的订阅在重连重放之前是断的；行情由页面级 connected 表达。
        if (sub.kind === 'dataset') setDatasetStatus(sub, 'retrying');
      }
      notify();
      scheduleReconnect();
    };
    next.addEventListener('close', drop);
    next.addEventListener('error', drop);
  };

  /** 停止当前 socket(不触发重连)。 */
  const closeSocket = (): void => {
    const current = socket;
    socket = undefined;
    opened = false;
    if (current === undefined) return;
    try {
      current.close();
    } catch {
      // 已经关掉的 socket 再关会抛;这里只关心它不再被使用。
    }
  };

  /** 退订一条；发帧与清账都只做一次。 */
  const unsubscribe = (id: string): void => {
    const current = subs.get(id);
    if (current !== undefined) {
      clearSubRetry(current);
      // dataset 句柄 stop 之后是终态 down；行情没有单条订阅的状态，由页面级表达。
      if (current.kind === 'dataset') {
        setDatasetStatus(current, 'down');
        // 终态之后再无变化；留着监听只会把卡片/store 的闭包钉在这个句柄上。
        current.statusListeners.clear();
      }
    }
    if (!subs.delete(id)) return;
    sendFrame(unsubscribeFrame(id));
  };

  /** 新订阅的公共开头：登记、必要时建连、已连上就补发订阅帧。 */
  const addSub = (id: string, sub: Sub): void => {
    subs.set(id, sub);
    if (socket === undefined) connect();
    else if (opened) sendFrame(subscribeFrame(id, sub));
  };

  return {
    subscribeSeries(query, onBar, onError) {
      // 已销毁的连接不再收订阅：登记进去只会留一个永远收不到帧的回调。
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'market', query, onBar, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeBook(query, onBook, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'book', query, onBook, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeTicker(query, onTicker, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'ticker', query, onTicker, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeTrades(query, onTrade, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'trades', query, onTrade, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeMarkPrice(query, onPrice, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'markPrice', query, onPayload: (payload) => { onPrice(payload as StreamMarkPrice); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeFundingRate(query, onRate, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'fundingRate', query, onPayload: (payload) => { onRate(payload as StreamFundingRate); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeLiquidations(query, onLiquidation, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'liquidations', query, onPayload: (payload) => { onLiquidation(payload as StreamLiquidation); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeBidsAsks(query, onQuote, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'bidsAsks', query, onPayload: (payload) => { onQuote(payload as StreamBidAsk); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeBalance(query, onBalance, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'balance', query, onPayload: (payload) => { onBalance(payload as StreamBalance); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeOrders(query, onOrder, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'orders', query, onPayload: (payload) => { onOrder(payload as StreamOrder); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribePositions(query, onPosition, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'positions', query, onPayload: (payload) => { onPosition(payload as StreamPosition); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeMyTrades(query, onTrade, onError) {
      if (disposed) return () => {};
      const id = `m${++lastId}`;
      addSub(id, { kind: 'myTrades', query, onPayload: (payload) => { onTrade(payload as StreamMyTrade); }, onError, attempts: 0 });
      return () => unsubscribe(id);
    },
    subscribeDataset(dataset, params, onData, onError) {
      if (disposed) {
        return {
          stop: () => {},
          refresh: () => {},
          onStatus: (callback) => { callback('down'); return () => {}; },
          get status(): StreamStatus { return 'down'; },
        };
      }
      const id = `d${++lastId}`;
      const sub: DatasetSub = {
        kind: 'dataset',
        dataset,
        params,
        onData,
        onError,
        attempts: 0,
        // ack 之前不知道上游挂没挂上；`subscribed` 会把它推到 live。
        state: 'retrying',
        statusListeners: new Set(),
      };
      addSub(id, sub);
      return {
        stop: () => unsubscribe(id),
        refresh: () => {
          // 已退订的句柄不能再发 refresh：宿主会回 bad-request，把一次过期点击
          // 变成卡片上的错误说明。
          if (!subs.has(id)) return;
          sendFrame({ op: 'refresh', id });
        },
        onStatus: (callback) => {
          // 已 stop 的句柄只回终态，不再留一个永远不会再响的监听。
          if (!subs.has(id)) {
            callback(sub.state);
            return () => {};
          }
          sub.statusListeners.add(callback);
          callback(sub.state);
          return () => { sub.statusListeners.delete(callback); };
        },
        get status() {
          return sub.state;
        },
      };
    },
    onStatus(callback) {
      statusListeners.add(callback);
      callback(isConnected());
      return () => { statusListeners.delete(callback); };
    },
    get connected() {
      return isConnected();
    },
    get status() {
      if (disposed || Impl === undefined) return 'down';
      if (!opened) return 'retrying';
      return upstreamState;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const sub of subs.values()) {
        clearSubRetry(sub);
        // 页面连接销毁后句柄不能再假装还活着；先通知再清账。
        if (sub.kind === 'dataset') {
          setDatasetStatus(sub, 'down');
          sub.statusListeners.clear();
        }
      }
      subs.clear();
      statusListeners.clear();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      closeSocket();
      options.onDispose?.();
    },
  };
}

/**
 * Hub 端点：同源 `ws(s)://<host>/dsh-invest/stream`；桌面端走 carrier 注入的
 * 真实 origin(页面在 `dsh-app://` 下时 `location.host` 是 `app`,连不上)。
 * @returns 端点 URL（没有页面环境时为空串）。
 */
export function hubStreamUrl(): string {
  return wsUrlOf('/dsh-invest/stream');
}

/** 页面级单例(所有图表适配器与 dataset 卡片共用一条连接)。 */
let shared: DataStream | undefined;

/**
 * 取页面级推送连接(懒建)。
 * @returns 单例。
 */
export function sharedDataStream(): DataStream {
  if (shared === undefined) {
    const created: DataStream = createDataStream({
      url: hubStreamUrl,
      // 宿主 Connection 在位时由它决定 origin/认证(桌面端 streamBaseUrl)。
      WebSocketImpl: carrierSocketImpl('/dsh-invest/stream'),
      // 被 dispose 的实例不能继续当单例：下次取要建一条新连接。只摘掉自己，
      // 别把 reset 之后已经建好的新单例一起清掉。
      onDispose: () => { if (shared === created) shared = undefined; },
    });
    shared = created;
  }
  return shared;
}

/** 丢掉单例(测试用;生产不需要)。 */
export function resetSharedDataStream(): void {
  shared?.dispose();
  shared = undefined;
}
