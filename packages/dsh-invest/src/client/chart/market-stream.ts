/**
 * 浏览器侧的行情推送连接(一条 WS,多路复用)。
 *
 * 为什么不是每条订阅一个 WebSocket:HTTP/1.1 下同一 origin 的并发连接是有上限的,
 * 一张 4 格布局就是 4 条订阅;多标签页更糟。所以这里**一个页面一条连接**,订阅
 * 在帧里用 `id` 区分。
 *
 * 三条约束:
 *  1. **连不上要能被上层看见**。宿主没有 `registerUpgrade`、WS 被中间层拦掉、
 *     页面还没拿到会话 —— 这些都不是"永远等下去"的理由:provider 收到
 *     `connected === false` 就回退自己的轮询,连上后再停。
 *  2. **重连必须重订阅**。宿主侧的订阅是连接级的,断线即拆;重连后要按当前订阅集
 *     重发一遍,否则图会安静地停在断线那一刻。
 *  3. **会话在连接时读**,不在这里缓存:`hello` 帧里的会话 id 是宿主解析工作区的
 *     唯一线索,而它可能在首次订阅之后才到(`session.ts` 的模块持有者)。
 *
 * @module dsh-invest/client/chart/market-stream
 */

import { parseMarketHostFrame, MARKET_STREAM_PATH } from '../../shared/market-stream.ts';
import type { OHLCV } from '@luxalgo/vela';
import type { ContractSpec, MarketFamily } from '../../shared/invest/identity.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import type { Timeframe } from '../../shared/invest/timeframe.ts';
import { getSessionId } from '../session.ts';

/** 浏览器 `WebSocket` 的最小面(测试注入替身)。 */
export interface MarketSocketLike {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void;
  send(data: string): void;
  close(): void;
}

/** 一次订阅的查询。 */
export interface MarketStreamQuery {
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

/** 构造选项。 */
export interface MarketStreamOptions {
  /** 端点;**函数**形式是为了每次(重)连都读当时的会话 id。 */
  readonly url: () => string;
  /** 可注入的 socket 实现(测试用替身)。 */
  readonly WebSocketImpl?: new (url: string) => MarketSocketLike;
  /** 重连参数;缺省 500 ms → 30 s,±20% 抖动。 */
  readonly reconnect?: { baseMs?: number; maxMs?: number; jitter?: number };
  /** 协议：Hub `/stream`（缺省）或旧 `/market`（只有显式传 `'market'` 才走）。 */
  readonly protocol?: 'market' | 'hub';
  /**
   * `dispose()` 之后的钩子。
   *
   * 单例用它把自己从模块变量上摘掉：否则 `sharedMarketStream()` 会继续返回一个
   * 已销毁的实例（`disposed` 之后不再建连接），页面从此永远拿不到推送。
   */
  readonly onDispose?: () => void;
}

/** 一条内部订阅。 */
interface Sub {
  readonly query: MarketStreamQuery;
  readonly onBar: (bar: OHLCV) => void;
  readonly onError: ((code: string, message: string) => void) | undefined;
}

/** 订阅 id 的单调游标(同一页面内稳定)。 */
let lastId = 0;

/**
 * 造一条浏览器推送连接。
 * @param options - 端点、socket 实现与重连参数。
 * @returns 推送面。
 */
export function createMarketStream(options: MarketStreamOptions): MarketStream {
  const baseMs = options.reconnect?.baseMs ?? 500;
  const maxMs = options.reconnect?.maxMs ?? 30_000;
  const jitter = options.reconnect?.jitter ?? 0.2;
  const Impl = options.WebSocketImpl
    ?? (globalThis as { WebSocket?: new (url: string) => MarketSocketLike }).WebSocket;

  const subs = new Map<string, Sub>();
  const statusListeners = new Set<(connected: boolean) => void>();
  let socket: MarketSocketLike | undefined;
  let opened = false;
  /*
   * socket 打开 ≠ 上游可用：Hub 会在连接不断的情况下报 `retrying`/`down`。
   * 把它并进 `connected`，上层才能回退轮询；否则一张图会安静地停在断线那一刻，
   * 而 socket 明明是开的。
   */
  let upstreamLive = true;
  let disposed = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const notify = (): void => {
    for (const listener of [...statusListeners]) listener(opened && upstreamLive);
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

  /*
   * Hub 是缺省协议：旧 `/market` 只剩显式传 `'market'` 的调用方（历史部署/测试），
   * 默认走旧通道会让新宿主的订阅帧永远收不到。
   */
  const hub = options.protocol !== 'market';

  /** 一帧订阅/退订；两种协议字段不同。 */
  const subscribeFrame = (id: string, sub: Sub): unknown => {
    if (!hub) return { topic: 'subscribe', id, ...sub.query };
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
  const unsubscribeFrame = (id: string): unknown => (hub ? { op: 'unsubscribe', id } : { topic: 'unsubscribe', id });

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
      const payload = frame['payload'];
      if (typeof payload !== 'object' || payload === null) return;
      sub.onBar({ ...(payload as OHLCV) });
      return;
    }
    if (frame['op'] === 'status') {
      const state = frame['state'];
      if (state !== 'live' && state !== 'retrying' && state !== 'down') return;
      const next = state === 'live';
      if (next === upstreamLive) return;
      upstreamLive = next;
      notify();
      return;
    }
    if (frame['op'] === 'error') {
      const code = typeof frame['code'] === 'string' ? frame['code'] : 'upstream-error';
      sub.onError?.(code, typeof frame['message'] === 'string' ? frame['message'] : '推送失败');
      /*
       * 传输级失败（上游不可用/限速）关掉 socket 走页面级重连：宿主在 ready 之前
       * 失败时还建不出可复用的 driver，Hub 不会替这次订阅排退避；不主动重连就会
       * 永久停在轮询。`not-covered`/`bad-args` 是永久错误，不重试。
       */
      if (code === 'upstream-error' || code === 'rate-limited') {
        try { socket?.close(); } catch { /* close 会触发 drop */ }
      }
    }
  };

  /** 打开(或重开)连接。 */
  const connect = (): void => {
    if (disposed || socket !== undefined || Impl === undefined) return;
    const url = options.url();
    if (url === '') return;
    let next: MarketSocketLike;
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
      upstreamLive = true;
      attempts = 0;
      notify();
      if (hub) {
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
          for (const [id, sub] of subs) sendFrame(subscribeFrame(id, sub));
        };
        announce();
        return;
      }
      // 会话只在连接时给一次:宿主据此解析工作区(与动作通道的 ready 同一信任模型)。
      const sessionId = getSessionId();
      sendFrame(sessionId === undefined ? { topic: 'hello' } : { topic: 'hello', sessionId });
      // 重连后按当前订阅集重发,否则断线期间订的那几条会永远安静。
      for (const [id, sub] of subs) {
        sendFrame({ topic: 'subscribe', id, ...sub.query });
      }
    });
    next.addEventListener('message', (event) => {
      if (disposed || socket !== next) return;
      if (hub) {
        handleHubFrame(event?.data);
        return;
      }
      const frame = parseMarketHostFrame(event?.data);
      if (frame === undefined) return;
      const sub = subs.get(frame.id);
      if (sub === undefined) return;
      if (frame.topic === 'bar') {
        const bar: OHLCV = { ...frame.bar };
        sub.onBar(bar);
        return;
      }
      if (frame.topic === 'error') {
        sub.onError?.(frame.code, frame.message);
      }
    });
    const drop = (): void => {
      if (socket !== next) return;
      socket = undefined;
      opened = false;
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

  return {
    subscribe(query, onBar, onError) {
      const id = `m${++lastId}`;
      subs.set(id, { query, onBar, onError });
      if (socket === undefined) connect();
      else if (opened) sendFrame(subscribeFrame(id, { query, onBar, onError }));
      return () => {
        if (!subs.delete(id)) return;
        sendFrame(unsubscribeFrame(id));
      };
    },
    onStatus(callback) {
      statusListeners.add(callback);
      callback(opened && upstreamLive);
      return () => { statusListeners.delete(callback); };
    },
    get connected() {
      return opened && upstreamLive;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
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
 * 旧协议端点：同源 `ws(s)://<host>/dsh-invest/market`；没有 `location` 时空串。
 *
 * 只有显式 `protocol: 'market'` 的调用方还会用它；页面级单例走 Hub。
 */
export function marketStreamUrl(): string {
  if (typeof location === 'undefined') return '';
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}${MARKET_STREAM_PATH}`;
}

/** Hub 端点：同源 `ws(s)://<host>/dsh-invest/stream`；没有 `location` 时空串。 */
export function hubStreamUrl(): string {
  if (typeof location === 'undefined') return '';
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}/dsh-invest/stream`;
}

/** 页面级单例(所有图表适配器共用一条连接)。 */
let shared: MarketStream | undefined;

/**
 * 取页面级推送连接(懒建)。
 * @returns 单例。
 */
export function sharedMarketStream(): MarketStream {
  // 缺省就是 Hub：单例是页面里唯一一条连接，没有理由再落到旧协议上。
  if (shared === undefined) {
    const created: MarketStream = createMarketStream({
      url: hubStreamUrl,
      protocol: 'hub',
      // 被 dispose 的实例不能继续当单例：下次取要建一条新连接。只摘掉自己，
      // 别把 reset 之后已经建好的新单例一起清掉。
      onDispose: () => { if (shared === created) shared = undefined; },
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
