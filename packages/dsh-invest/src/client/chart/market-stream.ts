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

import type { OHLCV } from '@luxalgo/vela';
import type { ContractSpec, MarketFamily } from '../../shared/invest/identity.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import type { Timeframe } from '../../shared/invest/timeframe.ts';
import { getSessionId } from '../session.ts';
import { wsUrlOf } from '../ws-url.ts';
import { carrierSocketImpl } from '../ws-carrier.ts';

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
  /** 这条订阅自己失败后已经重试过几次（每拿到一帧就清零）。 */
  attempts: number;
  /** 单条订阅的退避重订定时器；退订/断线/销毁都要清掉。 */
  retryTimer?: ReturnType<typeof setTimeout>;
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

  /** 停掉一条订阅自己的重试定时器（幂等）。 */
  const clearSubRetry = (sub: Sub): void => {
    if (sub.retryTimer !== undefined) clearTimeout(sub.retryTimer);
    sub.retryTimer = undefined;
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
      // 这条订阅已经恢复：退避计数清零，下一条错误从最短延迟重来。
      clearSubRetry(sub);
      sub.attempts = 0;
      sub.onBar({ ...(payload as OHLCV) });
      return;
    }
    if (frame['op'] === 'subscribed') {
      clearSubRetry(sub);
      sub.attempts = 0;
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
      for (const sub of subs.values()) clearSubRetry(sub);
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
      const sub: Sub = { query, onBar, onError, attempts: 0 };
      subs.set(id, sub);
      if (socket === undefined) connect();
      else if (opened) sendFrame(subscribeFrame(id, sub));
      return () => {
        const current = subs.get(id);
        if (current !== undefined) clearSubRetry(current);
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
      for (const sub of subs.values()) clearSubRetry(sub);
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
 */
export function hubStreamUrl(): string {
  return wsUrlOf('/dsh-invest/stream');
}

/** 页面级单例(所有图表适配器共用一条连接)。 */
let shared: MarketStream | undefined;

/**
 * 取页面级推送连接(懒建)。
 * @returns 单例。
 */
export function sharedMarketStream(): MarketStream {
  if (shared === undefined) {
    const created: MarketStream = createMarketStream({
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
export function resetSharedMarketStream(): void {
  shared?.dispose();
  shared = undefined;
}
