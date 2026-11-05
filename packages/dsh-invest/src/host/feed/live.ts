/**
 * 实时行情:先建 WebSocket,建不起来才回退到 HTTP 轮询。
 *
 * 为什么要有这一层:轮询每个标的每 5 秒一个请求,一个工作区里 12 个标的、几条
 * Run 就是每分钟几百个请求,而这些请求在交易所侧本来可以是一条长连接。所以默认
 * 走推送;WebSocket 握手失败(地域限制、代理、端点故障)时才回退轮询,并且**在
 * 后台继续重连** —— 一次失败只该降级,不该让这条序列永远停在轮询。
 *
 * 三条边界:
 *
 * 1. **只有描述过的 venue 才建 WebSocket**(见 {@link ./streams.ts});猜频道比慢
 *    一拍更坏。
 * 2. **回退是状态,不是异常**:`transport()` 随时可读,界面/诊断能说清「现在到底
 *    是推的还是拉的」。
 * 3. **这里不做去重**:同一根正在形成的 K 线会被推送多次,去重与「哪根算收盘」
 *    属于调用方(它同时要按 bar 时间推进自己的状态)。
 *
 * @module dsh-invest/host/feed/live
 */

import { WebSocket as WsWebSocket } from 'ws';
import type { FeedBar } from './index.ts';
import { createChannelPool, type ChannelPool } from './pool.ts';
import {
  decodeFrame,
  streamOf,
  VENUE_STREAMS,
  type StreamQuery,
  type VenueStream,
  type VenueStreamBatch,
} from './streams.ts';

/** 传输方式。`connecting` 表示 WebSocket 握手还没结果,轮询也还没开始。 */
export type LiveTransport = 'connecting' | 'websocket' | 'polling';

/** 一次推送/轮询读到的 K 线。 */
export interface LiveBarEvent {
  readonly bar: FeedBar;
  /** 上游明确说这根已收盘;轮询与不提供该标志的源恒为 false。 */
  readonly closed: boolean;
  readonly transport: LiveTransport;
}

/** 一次实时订阅。 */
export interface LiveSubscription {
  readonly query: StreamQuery & { readonly venue: string };
  /** 当前传输方式;WebSocket 断了但重连成功后会回到 `websocket`。 */
  transport(): LiveTransport;
  stop(): void;
}

/** 实时行情入口。 */
export interface LiveBars {
  subscribe(
    query: StreamQuery & { readonly venue: string },
    onBar: (event: LiveBarEvent) => void,
  ): LiveSubscription;
  /** 诊断:当前每条订阅的传输方式。 */
  transports(): readonly { readonly venue: string; readonly ticker: string; readonly timeframe: string; readonly transport: LiveTransport }[];
  /** 停掉全部订阅(插件卸载/工作区关闭)。 */
  stopAll(): void;
}

/** WebSocket 客户端最小面;`ws` 与浏览器 WebSocket 都满足。 */
export interface LiveSocket {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

/** 握手超时/重连的计时器。测试用假时钟。 */
export interface LiveBarsOptions {
  /** 取一段行情;轮询回退与首帧补历史都用它。 */
  readonly bars: (query: {
    readonly venue: string;
    readonly ticker: string;
    readonly timeframe: string;
    readonly limit: number;
    readonly session?: 'regular' | 'extended';
  }) => Promise<readonly FeedBar[]>;
  /** 推送描述;缺省 {@link VENUE_STREAMS}。 */
  readonly streams?: readonly VenueStream[];
  /**
   * WebSocket 工厂;缺省 `ws`。
   *
   * 允许异步:宿主侧要按工作区设置决定「这条连接走哪个代理」,而设置读取是异步的。
   */
  readonly connect?: (
    url: string,
    query: StreamQuery & { readonly venue: string },
  ) => LiveSocket | Promise<LiveSocket>;
  /** 轮询间隔,缺省 5 秒。 */
  readonly pollIntervalMs?: number;
  /** 握手超时,缺省 8 秒。超时按失败处理,回退轮询并继续重连。 */
  readonly connectTimeoutMs?: number;
  /** 重连退避的起点,缺省 1 秒。 */
  readonly reconnectMinMs?: number;
  /** 重连退避的上限,缺省 30 秒。 */
  readonly reconnectMaxMs?: number;
  /**
   * venue id → 推送描述查表用的 id。缺省原样。
   *
   * 交易所 Key 派生源(`binance_spot_*`)是同一个上游的多个身份,频道表按 base
   * venue 写;取数仍用原 id(那决定代理与来源)。
   */
  readonly venueForStream?: (venue: string) => string;
  /** 诊断出口;每类失败只报一次。 */
  readonly warn?: (message: string) => void;
}

/** 缺省工厂:Node 侧的 `ws`。 */
function defaultConnect(url: string): LiveSocket {
  return new WsWebSocket(url) as unknown as LiveSocket;
}

/** 计时器句柄(只用于 clear)。 */
type Timer = ReturnType<typeof setTimeout>;

/** 同步工厂不该因为「可能异步」而多让出一拍:测试与默认 `ws` 都是同步的。 */
function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { then?: unknown }).then === 'function';
}

/** 造一个实时行情源。 */
export function createLiveBars(options: LiveBarsOptions): LiveBars {
  const warn = options.warn ?? (() => {});
  const streams = options.streams ?? VENUE_STREAMS;
  const connect = options.connect ?? defaultConnect;
  const pollIntervalMs = options.pollIntervalMs ?? 5_000;
  const connectTimeoutMs = options.connectTimeoutMs ?? 8_000;
  const reconnectMinMs = options.reconnectMinMs ?? 1_000;
  const reconnectMaxMs = options.reconnectMaxMs ?? 30_000;
  const active = new Set<InternalSubscription>();
  /**
   * 声明了 `batch` 的流 → 一条连接池。
   *
   * 按 `stream.id` 分池(一个 LiveBars 会服务多个 venue);池内部再按 venue 分连接。
   * 没声明 `batch` 的流永远不会出现在这张表里,走下面原来的单流路径。
   */
  const pools = new Map<string, ChannelPool>();
  const poolFor = (stream: VenueStream & { readonly batch: VenueStreamBatch }): ChannelPool => {
    let pool = pools.get(stream.id);
    if (pool === undefined) {
      pool = createChannelPool({
        stream,
        connect,
        connectTimeoutMs,
        reconnectMinMs,
        reconnectMaxMs,
        warn,
      });
      pools.set(stream.id, pool);
    }
    return pool;
  };

  interface InternalSubscription extends LiveSubscription {
    readonly onBar: (event: LiveBarEvent) => void;
  }

  function makeSubscription(
    query: StreamQuery & { readonly venue: string },
    onBar: (event: LiveBarEvent) => void,
  ): InternalSubscription {
    const stream = streamOf((options.venueForStream ?? ((venue: string) => venue))(query.venue), streams);
    // 这条流能多路复用、且这个周期拼得出频道 ⇒ 走池;否则走下面原来的单流路径。
    const pooledChannel = stream?.batch?.channel(query);
    /** 走池时拿到的句柄;单流路径恒为 undefined。 */
    let pooled: { stop(): void } | undefined;
    let stopped = false;
    let transport: LiveTransport = 'connecting';
    let socket: LiveSocket | undefined;
    let pollTimer: Timer | undefined;
    let reconnectTimer: Timer | undefined;
    let connectTimer: Timer | undefined;
    let attempt = 0;
    /** 轮询是不是开着(setTimeout 链的开关;WS 一好就关)。 */
    let polling = false;
    /** 连续失败次数:退避按它翻倍,成功一次清零。 */
    let pollFailures = 0;
    /** 每次 stop/重连都会推进它:异步 connect 回来时用它判断这一枪是否已经作废。 */
    let generation = 0;
    const warned = new Set<string>();

    const warnOnce = (key: string, message: string): void => {
      if (warned.has(key)) return;
      warned.add(key);
      warn(message);
    };

    const clearConnectTimer = (): void => {
      if (connectTimer === undefined) return;
      clearTimeout(connectTimer);
      connectTimer = undefined;
    };

    const clearPollTimer = (): void => {
      polling = false;
      if (pollTimer === undefined) return;
      clearTimeout(pollTimer);
      pollTimer = undefined;
    };

    const clearReconnectTimer = (): void => {
      if (reconnectTimer === undefined) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    };

    /**
     * 丢掉一条 socket:该关的关,该吞的吞。
     *
     * 为什么不能把 `onerror` 置空再 close:`ws` 在 CONNECTING 上 close() 走
     * abortHandshake,把 "closed before the connection was established" 排到
     * **下一次 nextTick** 的 'error' 事件里。close() 外面的 try/catch 抓不到这个
     * 异步错误;而没有 'error' 监听器时 EventEmitter 会直接把它抛成未捕获异常,
     * 桌面宿主据此判定致命并退出整个 DSH Host(窗口随即断连)。
     * 所以这里留一个空监听器接住它,而不是置空。
     */
    const discardSocket = (current: LiveSocket): void => {
      current.onopen = null;
      current.onmessage = null;
      current.onerror = () => {};
      current.onclose = null;
      try {
        current.close();
      } catch {
        // 已经关掉的 socket 再 close 会抛;这里只关心它不再回调。
      }
    };

    const closeSocket = (): void => {
      const current = socket;
      socket = undefined;
      if (current === undefined) return;
      discardSocket(current);
    };

    const emit = (event: LiveBarEvent): void => {
      if (stopped) return;
      try {
        onBar(event);
      } catch (error) {
        warnOnce('consumer', `行情订阅的回调抛错(已忽略):${String(error)}`);
      }
    };

    /**
     * 下一拍等多久。
     *
     * 失败后按 2 的幂拉长(上限 60 秒)。为什么不用固定间隔:一次失败通常意味着
     * 链路已经不行了(代理断了、节点在切),而 5 秒一拍的重试只会把同一条坏链路
     * 挤得更死 —— 实测时这里每一拍都在超时,却又每 5 秒再来一次。
     */
    const pollDelay = (): number => {
      if (pollFailures === 0) return pollIntervalMs;
      return Math.min(60_000, pollIntervalMs * 2 ** (pollFailures - 1));
    };

    const schedulePoll = (): void => {
      if (stopped || !polling) return;
      pollTimer = setTimeout(() => {
        pollTimer = undefined;
        void pollOnce();
      }, pollDelay());
    };

    const pollOnce = async (): Promise<void> => {
      if (stopped || !polling) return;
      try {
        const rows = await options.bars({ ...query, limit: 1 });
        const last = rows.at(-1);
        if (last !== undefined) emit({ bar: last, closed: false, transport: 'polling' });
        pollFailures = 0;
      } catch (error) {
        pollFailures = Math.min(pollFailures + 1, 8);
        warnOnce('poll', `轮询 ${query.venue}/${query.ticker} 失败:${String(error)}`);
      } finally {
        schedulePoll();
      }
    };

    const startPolling = (): void => {
      if (stopped || polling) return;
      polling = true;
      transport = 'polling';
      // 立刻拉一次(新订阅者不该等满一个间隔),之后按退避链走。
      void pollOnce();
    };

    const startReconnect = (): void => {
      if (stopped || reconnectTimer !== undefined) return;
      const delay = Math.min(reconnectMaxMs, reconnectMinMs * 2 ** attempt);
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        void attemptWebSocket();
      }, delay);
    };

    const failure = (reason: string): void => {
      if (stopped) return;
      clearConnectTimer();
      closeSocket();
      warnOnce('socket', `${query.venue}/${query.ticker} 的 WebSocket 不可用(${reason}),已回退 HTTP 轮询。`);
      startPolling();
      startReconnect();
    };

    const attemptWebSocket = async (): Promise<void> => {
      if (stopped) return;
      const mine = ++generation;
      // 没有推送描述、或这个周期拼不出频道:直接轮询,不必每 30 秒空试一次。
      if (stream === undefined) {
        startPolling();
        return;
      }
      const url = stream.url(query);
      if (url === undefined) {
        startPolling();
        return;
      }
      transport = 'connecting';
      let next: LiveSocket;
      try {
        const created = connect(url, query);
        // 只有真的是 Promise 才 await:同步工厂保持「subscribe 返回时 socket 已建」。
        next = isPromiseLike(created) ? await created : created;
      } catch (error) {
        failure(`connect: ${String(error)}`);
        return;
      }
      // async 期间被 stop、或被更晚的一次重连取代:这一条不能再用。
      if (stopped || mine !== generation) {
        discardSocket(next);
        return;
      }
      socket = next;
      next.onopen = () => {
        if (stopped || socket !== next) return;
        clearConnectTimer();
        clearPollTimer();
        transport = 'websocket';
        attempt = 0;
        const frame = stream.subscribe?.(query);
        if (frame !== undefined) {
          try {
            next.send(JSON.stringify(frame));
          } catch (error) {
            failure(`subscribe: ${String(error)}`);
          }
        }
      };
      next.onmessage = (event) => {
        if (stopped || socket !== next) return;
        for (const item of decodeFrame(stream, event.data)) {
          emit({ bar: item.bar, closed: item.closed === true, transport: 'websocket' });
        }
      };
      next.onerror = () => {
        if (stopped || socket !== next) return;
        failure('error');
      };
      next.onclose = () => {
        if (stopped || socket !== next) return;
        failure('closed');
      };
      connectTimer = setTimeout(() => {
        if (stopped || socket !== next) return;
        failure('timeout');
      }, connectTimeoutMs);
    };

    const subscription: InternalSubscription = {
      query,
      onBar,
      transport: () => transport,
      stop() {
        if (stopped) return;
        stopped = true;
        generation += 1;
        active.delete(subscription);
        clearConnectTimer();
        clearPollTimer();
        clearReconnectTimer();
        closeSocket();
        // 池里只拆自己这一条频道;连接由池按「还有没有人用」决定关不关,
        // 重连也归池(所以这里不 startReconnect)。
        pooled?.stop();
        pooled = undefined;
      },
    };

    if (stream?.batch !== undefined && pooledChannel !== undefined) {
      const pool = poolFor(stream as VenueStream & { readonly batch: VenueStreamBatch });
      pooled = pool.attach(
        { query, channel: pooledChannel },
        {
          bars: (items) => {
            for (const item of items) {
              emit({ bar: item.bar, closed: item.closed === true, transport: 'websocket' });
            }
          },
          // 连上就停轮询;断了就起轮询。连接级的退避在池里,不在这里。
          up: () => {
            transport = 'websocket';
            attempt = 0;
            clearPollTimer();
          },
          down: () => { startPolling(); },
        },
      );
      active.add(subscription);
      return subscription;
    }

    void attemptWebSocket();
    return subscription;
  }

  return {
    subscribe(query, onBar) {
      const subscription = makeSubscription(query, onBar);
      active.add(subscription);
      return subscription;
    },
    transports() {
      return [...active].map((subscription) => ({
        venue: subscription.query.venue,
        ticker: subscription.query.ticker,
        timeframe: subscription.query.timeframe,
        transport: subscription.transport(),
      }));
    },
    stopAll() {
      for (const subscription of [...active]) subscription.stop();
      for (const pool of pools.values()) pool.stop();
      pools.clear();
    },
  };
}
