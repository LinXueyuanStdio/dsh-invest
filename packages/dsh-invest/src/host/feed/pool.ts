/**
 * 合并连接池:一条上游 WebSocket 装多条频道(交易所的 combined stream)。
 *
 * 为什么要有这一层:`live.ts` 是「一条订阅一个 socket」的生命周期。同一个工作区开
 * 10 个面板就是 10 条到同一 origin 的连接 —— 10 次 TLS、10 条重连链、10 份心跳,
 * 而交易所侧本来可以是一条(见 `docs/superpowers/specs/2026-11-06-combined-stream-design.md`)。
 * `live-registry` 只能把**同一条序列**的多个消费者收成一条,收不了 10 条不同序列。
 *
 * 五条边界:
 *  1. **键是 venue,不是 stream.id、不是 origin**:代理是按 provider/venue 配的
 *     (`src/index.ts` 的 `hostProviderOf`),跨 venue 合并等于让一条连接替另一条走
 *     代理 —— 那种错误只会表现为「某些请求走了别人的代理」,没有报错。`LiveBars`
 *     已经按工作区一个实例,所以工作区天然在键里。
 *  2. **握手期间挂上来的频道**进 `pending`,连上之后用一帧补发,不重连。
 *  3. **连接级失败只有一条重连链**:一次断线不该变成 N 条订阅各起一条重连。
 *  4. **不加宽限期**:`live-registry` 已经有 30 秒,再叠一层只会让空连接多活半分钟。
 *  5. **一帧坏数据不能断连接**:解析失败、频道名认不出,都只丢那一帧。
 *
 * @module dsh-invest/host/feed/pool
 */

import type { LiveSocket } from './live.ts';
import type { StreamBar, StreamQuery, VenueStream, VenueStreamBatch } from './streams.ts';

/** 一条频道的消费者。 */
export interface ChannelSink {
  /** 这条频道的一帧(已由 `VenueStream.parse` 解过)。 */
  bars(items: readonly StreamBar[]): void;
  /** 连接开着。订阅者据此停掉自己的轮询。 */
  up(): void;
  /** 连接断了。订阅者据此回退轮询。 */
  down(): void;
}

/** 一次占用的句柄。`stop()` 幂等。 */
export interface PooledChannel {
  stop(): void;
}

/** 构造参数。 */
export interface ChannelPoolOptions {
  /** 声明了 `batch` 的推送描述。 */
  readonly stream: VenueStream & { readonly batch: VenueStreamBatch };
  /**
   * 建连。与 `LiveBarsOptions.connect` 同形:宿主按工作区设置选代理,可能是异步的。
   * `query` 取**第一个**挂上来的订阅(代理按它的 venue 选)。
   */
  readonly connect: (
    url: string,
    query: StreamQuery & { readonly venue: string },
  ) => LiveSocket | Promise<LiveSocket>;
  /** 握手超时;缺省 8 秒。 */
  readonly connectTimeoutMs?: number;
  /** 重连退避起点;缺省 1 秒。 */
  readonly reconnectMinMs?: number;
  /** 重连退避上限;缺省 30 秒。 */
  readonly reconnectMaxMs?: number;
  /** 每条连接最多装多少频道;缺省 256。 */
  readonly maxChannelsPerConnection?: number;
  /** 诊断出口;同一连接的同类失败只报一次。 */
  readonly warn?: (message: string) => void;
}

/** 池。 */
export interface ChannelPool {
  /**
   * 占一个频道。登记完成后、返回之前同步播一次连接状态:
   * `open` ⇒ `up()`;`down` ⇒ `down()`;`connecting` ⇒ 不回调。
   */
  attach(
    input: {
      readonly query: StreamQuery & { readonly venue: string };
      readonly channel: string;
    },
    sink: ChannelSink,
  ): PooledChannel;
  /** 关掉所有连接与定时器。 */
  stop(): void;
}

/** 一条共享连接。 */
interface Connection {
  readonly venue: string;
  /** 建连时交给 `connect` 的查询(代理按它选)。 */
  readonly query: StreamQuery & { readonly venue: string };
  socket: LiveSocket | undefined;
  state: 'connecting' | 'open' | 'down';
  /** 频道 → 订阅者。 */
  readonly channels: Map<string, Set<ChannelSink>>;
  /** 已经交给上游的频道(建连 URL 里带的,或发过 SUBSCRIBE 的)。 */
  readonly sent: Set<string>;
  /** 还没跟上游说过的增 / 删;同一轮事件循环里的增删合成一帧。 */
  readonly pendingAdd: Set<string>;
  readonly pendingRemove: Set<string>;
  flushTimer: ReturnType<typeof setTimeout> | undefined;
  reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  connectTimer: ReturnType<typeof setTimeout> | undefined;
  /** 连续失败次数:退避按它翻倍,连上之后清零。 */
  attempt: number;
  /** 每次建连/丢弃推进它:异步 `connect` 回来时靠它判断这一枪是否作废。 */
  generation: number;
  closed: boolean;
  readonly warned: Set<string>;
}

/** 同步工厂不该因为「可能异步」而多让出一拍(与 `live.ts` 同一条判断)。 */
function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { then?: unknown }).then === 'function';
}

/** 跑一个回调,抛错只 warn:一个订阅者写坏了不该拖垮同一条连接上的其它频道。 */
function safely(run: () => void, warn: (message: string) => void): void {
  try {
    run();
  } catch (error) {
    warn(`行情订阅的回调抛错(已忽略):${String(error)}`);
  }
}

/**
 * 丢掉一条 socket:该关的关,该吞的吞。
 *
 * 为什么不能把 `onerror` 置空再 close:`ws` 在 CONNECTING 上 close() 走
 * abortHandshake,把 "closed before the connection was established" 排到**下一次**
 * nextTick 的 'error' 事件里。close() 外面的 try/catch 抓不到这个异步错误;而没有
 * 'error' 监听器时 EventEmitter 会直接把它抛成未捕获异常,桌面宿主据此判定致命并
 * 退出整个 DSH Host(窗口随即断连)。所以留一个空监听器接住它,而不是置空。
 */
function discardSocket(socket: LiveSocket): void {
  socket.onopen = null;
  socket.onmessage = null;
  socket.onerror = () => {};
  socket.onclose = null;
  try {
    socket.close();
  } catch {
    // 已经关掉的 socket 再 close 会抛;这里只关心它不再回调。
  }
}

const DEFAULT_CONNECT_TIMEOUT_MS = 8_000;
const DEFAULT_RECONNECT_MIN_MS = 1_000;
const DEFAULT_RECONNECT_MAX_MS = 30_000;
const DEFAULT_MAX_CHANNELS_PER_CONNECTION = 256;

/** 一帧最多带多少个频道:入站消息预算是 5 条/秒(ping/pong 也算),合并得越狠越安全。 */
const CONTROL_FRAME_CHANNELS = 200;

/** 把一组频道按每帧上限切开。 */
function chunksOf(channels: readonly string[]): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < channels.length; index += CONTROL_FRAME_CHANNELS) {
    chunks.push(channels.slice(index, index + CONTROL_FRAME_CHANNELS));
  }
  return chunks;
}

/** 把一帧原始数据解成 JSON 值;解不出来返回 undefined(由调用方丢掉这一帧)。 */
function decodePayload(raw: unknown): unknown {
  if (typeof raw !== 'string' && !(raw instanceof Uint8Array)) return raw;
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * 造一个连接池。
 * @param options - 推送描述、建连工厂与时间参数。
 * @returns 池。
 */
export function createChannelPool(options: ChannelPoolOptions): ChannelPool {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const reconnectMinMs = options.reconnectMinMs ?? DEFAULT_RECONNECT_MIN_MS;
  const reconnectMaxMs = options.reconnectMaxMs ?? DEFAULT_RECONNECT_MAX_MS;
  const maxChannels = options.maxChannelsPerConnection ?? DEFAULT_MAX_CHANNELS_PER_CONNECTION;
  /** venue → 这个 venue 下的连接(可能多条:每条装 `maxChannels` 个频道)。 */
  const connections = new Map<string, Connection[]>();
  let stopped = false;

  /** 同一条连接的同类失败只报一次。 */
  const warnOnce = (connection: Connection, key: string, message: string): void => {
    if (connection.warned.has(key)) return;
    connection.warned.add(key);
    warn(message);
  };

  /** 给一条连接上的所有订阅者发一次状态。 */
  const notify = (connection: Connection, which: 'up' | 'down'): void => {
    for (const sinks of connection.channels.values()) {
      for (const sink of [...sinks]) {
        safely(() => { if (which === 'up') sink.up(); else sink.down(); }, warn);
      }
    }
  };

  /** 清掉一条连接上的定时器(关机与失败都要清,否则重连链会在关了之后继续跑)。 */
  const clearTimers = (connection: Connection): void => {
    for (const timer of [connection.flushTimer, connection.reconnectTimer, connection.connectTimer]) {
      if (timer !== undefined) clearTimeout(timer);
    }
    connection.flushTimer = undefined;
    connection.reconnectTimer = undefined;
    connection.connectTimer = undefined;
  };

  /**
   * 发一帧控制消息;返回「是否真的发出去了」。
   *
   * 返回值的用处:只有真发出去的帧才把频道记成 `sent`。provider 可能返回 undefined、
   * socket 可能刚好断 —— 记错了的话,这条频道要等到下一次重连才会被重新订阅。
   */
  const sendControl = (connection: Connection, frame: unknown): boolean => {
    const socket = connection.socket;
    if (connection.state !== 'open' || socket === undefined || frame === undefined) return false;
    try {
      socket.send(JSON.stringify(frame));
      return true;
    } catch (error) {
      warnOnce(connection, 'send', `行情控制帧发送失败(已忽略):${String(error)}`);
      return false;
    }
  };

  /** 把这一轮攒下的增删合成帧发出去。 */
  const flush = (connection: Connection): void => {
    connection.flushTimer = undefined;
    // 没开就原样留着:连上之后 `open` 会再调一次,那时才真的订。
    if (connection.closed || connection.state !== 'open') return;
    const toSubscribe = [...connection.pendingAdd].filter(
      (channel) => connection.channels.has(channel) && !connection.sent.has(channel),
    );
    const toUnsubscribe = [...connection.pendingRemove].filter(
      (channel) => !connection.channels.has(channel) && connection.sent.has(channel),
    );
    connection.pendingAdd.clear();
    connection.pendingRemove.clear();
    const subscribe = options.stream.batch.subscribe;
    if (subscribe !== undefined) {
      for (const chunk of chunksOf(toSubscribe)) {
        let frame: unknown;
        try {
          frame = subscribe(chunk);
        } catch (error) {
          // provider 是外部代码:抛错只该让这一帧作废,不该冒到定时器里。
          warnOnce(connection, 'subscribe', `订阅帧生成失败(已忽略):${String(error)}`);
          break;
        }
        if (!sendControl(connection, frame)) continue;
        for (const channel of chunk) connection.sent.add(channel);
      }
    }
    const unsubscribe = options.stream.batch.unsubscribe;
    if (unsubscribe !== undefined) {
      for (const chunk of chunksOf(toUnsubscribe)) {
        let frame: unknown;
        try {
          frame = unsubscribe(chunk);
        } catch (error) {
          warnOnce(connection, 'unsubscribe', `退订帧生成失败(已忽略):${String(error)}`);
          break;
        }
        if (!sendControl(connection, frame)) continue;
        for (const channel of chunk) connection.sent.delete(channel);
      }
    }
  };

  /** 同一轮事件循环里的增/删合并成一帧(入站消息预算是 5 条/秒)。 */
  const scheduleFlush = (connection: Connection): void => {
    if (connection.closed || connection.flushTimer !== undefined) return;
    connection.flushTimer = setTimeout(() => { flush(connection); }, 0);
  };

  /** 关机:丢 socket、从表里删掉。 */
  const closeConnection = (connection: Connection): void => {
    if (connection.closed) return;
    connection.closed = true;
    connection.generation += 1;
    clearTimers(connection);
    const socket = connection.socket;
    connection.socket = undefined;
    connection.state = 'down';
    if (socket !== undefined) discardSocket(socket);
    const bucket = connections.get(connection.venue);
    if (bucket === undefined) return;
    const index = bucket.indexOf(connection);
    if (index >= 0) bucket.splice(index, 1);
    if (bucket.length === 0) connections.delete(connection.venue);
  };

  /**
   * 这条连接还能不能收下这个频道。
   *
   * 已经开着的连接只有在流声明了 `subscribe`(能动态加频道)时才还能收;否则
   * 「加频道」只能靠新开一条 —— 装作收下了就是静默丢数据。
   */
  const canAccept = (connection: Connection, channel: string): boolean => {
    if (connection.closed) return false;
    if (connection.channels.has(channel)) return true;
    if (connection.channels.size >= maxChannels) return false;
    // 不能动态加频道的流:只有「还没建连」(down)的连接还能收 —— 它的 URL 会带上
    // 这个频道。已经开着的、正在握手的都不行(URL 已经发出去了,加不进去),
    // 装作收下了就是静默丢数据。
    if (connection.state !== 'down' && options.stream.batch.subscribe === undefined) return false;
    return true;
  };

  /** 连接失败:置 down、丢 socket、通知所有订阅者。 */
  const fail = (connection: Connection, reason: string): void => {
    if (connection.closed) return;
    clearTimers(connection);
    connection.state = 'down';
    connection.generation += 1;
    const socket = connection.socket;
    connection.socket = undefined;
    if (socket !== undefined) discardSocket(socket);
    warnOnce(connection, reason, `行情合并连接不可用(${reason}),这条连接上的订阅已回退轮询。`);
    notify(connection, 'down');
    scheduleReconnect(connection);
  };

  /**
   * 重连:一条连接只有一条退避链。
   *
   * 为什么不是每个订阅者各自重连(今天 `live.ts` 的做法):一次断线会变成 N 条连接
   * 同时重连同一个端点 —— 2026-11-03 那次流量事故就是这个形状。
   */
  const scheduleReconnect = (connection: Connection): void => {
    if (stopped || connection.closed || connection.reconnectTimer !== undefined) return;
    const delay = Math.min(reconnectMaxMs, reconnectMinMs * 2 ** connection.attempt);
    connection.attempt += 1;
    connection.reconnectTimer = setTimeout(() => {
      connection.reconnectTimer = undefined;
      connectNow(connection);
    }, delay);
  };

  /** 派发一帧:认频道 → 解析 → 交给这条频道的订阅者。 */
  const handleFrame = (connection: Connection, raw: unknown): void => {
    const payload = decodePayload(raw);
    if (payload === undefined) return;
    let channel: string | undefined;
    try {
      channel = options.stream.batch.channelOf(payload);
    } catch (error) {
      warnOnce(connection, 'channelOf', `帧 → 频道解析抛错(已丢掉这一帧):${String(error)}`);
      return;
    }
    if (channel === undefined) return;
    const sinks = connection.channels.get(channel);
    if (sinks === undefined || sinks.size === 0) return;
    let items: readonly StreamBar[];
    try {
      items = options.stream.parse(payload);
    } catch (error) {
      // provider 是外部代码:一次坏帧不该断掉整条连接上的 10 个频道。
      warnOnce(connection, 'parse', `行情帧解析抛错(已丢掉这一帧):${String(error)}`);
      return;
    }
    if (items.length === 0) return;
    for (const sink of [...sinks]) safely(() => sink.bars(items), warn);
  };

  /** 接上一条 socket。 */
  const adopt = (connection: Connection, socket: LiveSocket): void => {
    connection.socket = socket;
    connection.state = 'connecting';
    socket.onopen = () => {
      if (connection.socket !== socket) return;
      connection.state = 'open';
      connection.attempt = 0;
      if (connection.connectTimer !== undefined) {
        clearTimeout(connection.connectTimer);
        connection.connectTimer = undefined;
      }
      // 握手期间挂上来的频道在这一帧补上;URL 已经带全时这里什么都不发。
      flush(connection);
      notify(connection, 'up');
    };
    socket.onmessage = (event) => {
      if (connection.socket !== socket) return;
      handleFrame(connection, event.data);
    };
    socket.onerror = () => {
      if (connection.socket !== socket) return;
      fail(connection, 'error');
    };
    socket.onclose = () => {
      if (connection.socket !== socket) return;
      fail(connection, 'closed');
    };
    connection.connectTimer = setTimeout(() => {
      if (connection.socket !== socket) return;
      fail(connection, 'timeout');
    }, connectTimeoutMs);
  };

  /** 建连。 */
  const connectNow = (connection: Connection): void => {
    if (stopped || connection.closed) return;
    const channels = [...connection.channels.keys()];
    if (channels.length === 0) {
      closeConnection(connection);
      return;
    }
    let url: string | undefined;
    try {
      url = options.stream.batch.url(channels);
    } catch (error) {
      fail(connection, `url: ${String(error)}`);
      return;
    }
    if (url === undefined) {
      fail(connection, 'url');
      return;
    }
    const mine = ++connection.generation;
    connection.state = 'connecting';
    // `sent` 只反映这一条 URL 带上去的频道;上一次连接订过的不能残留。
    connection.sent.clear();
    for (const channel of channels) connection.sent.add(channel);
    let created: LiveSocket | Promise<LiveSocket>;
    try {
      created = options.connect(url, connection.query);
    } catch (error) {
      fail(connection, `connect: ${String(error)}`);
      return;
    }
    if (isPromiseLike(created)) {
      void created.then((socket) => {
        if (stopped || connection.closed || mine !== connection.generation) {
          discardSocket(socket);
          return;
        }
        adopt(connection, socket);
      }, (error: unknown) => {
        if (mine !== connection.generation) return;
        fail(connection, `connect: ${String(error)}`);
      });
      return;
    }
    adopt(connection, created);
  };

  /** 造一条新连接并挂上第一个频道。 */
  const createConnection = (query: StreamQuery & { readonly venue: string }): Connection => {
    return {
      venue: query.venue,
      query,
      socket: undefined,
      state: 'down',
      channels: new Map(),
      sent: new Set(),
      pendingAdd: new Set(),
      pendingRemove: new Set(),
      flushTimer: undefined,
      reconnectTimer: undefined,
      connectTimer: undefined,
      attempt: 0,
      generation: 0,
      closed: false,
      warned: new Set(),
    };
  };

  /** 减掉一个订阅者;频道空了就停、连接空了就关。 */
  const release = (connection: Connection, channel: string, sink: ChannelSink): void => {
    if (connection.closed) return;
    const sinks = connection.channels.get(channel);
    if (sinks === undefined) return;
    sinks.delete(sink);
    if (sinks.size > 0) return;
    connection.channels.delete(channel);
    connection.pendingAdd.delete(channel);
    if (connection.channels.size === 0) {
      closeConnection(connection);
      return;
    }
    if (connection.sent.has(channel)) connection.pendingRemove.add(channel);
    scheduleFlush(connection);
  };

  return {
    attach(input, sink) {
      if (stopped) {
        return { stop() { /* 池已经关了:什么都不做 */ } };
      }
      const venue = input.query.venue;
      let bucket = connections.get(venue);
      if (bucket === undefined) {
        bucket = [];
        connections.set(venue, bucket);
      }
      let current = bucket.find((candidate) => canAccept(candidate, input.channel));
      const fresh = current === undefined;
      if (current === undefined) {
        current = createConnection(input.query);
        bucket.push(current);
      }
      let sinks = current.channels.get(input.channel);
      if (sinks === undefined) {
        sinks = new Set();
        current.channels.set(input.channel, sinks);
        if (current.sent.has(input.channel)) {
          // 上游已经订着这条(另一个订阅者刚走又回来):撤销那次退订,不再发帧。
          current.pendingRemove.delete(input.channel);
        } else {
          current.pendingAdd.add(input.channel);
        }
      }
      sinks.add(sink);
      if (fresh) connectNow(current);
      // 播种:只在「已经开」或「已经断」时说话。`connecting` 就是真话,播 down 会让
      // `live.ts` 白打一次 REST 轮询。
      if (current.state === 'open') safely(() => sink.up(), warn);
      else if (current.state === 'down') safely(() => sink.down(), warn);
      scheduleFlush(current);
      let done = false;
      return {
        stop() {
          if (done) return;
          done = true;
          release(current, input.channel, sink);
        },
      };
    },
    stop() {
      if (stopped) return;
      stopped = true;
      for (const bucket of [...connections.values()]) {
        for (const connection of [...bucket]) closeConnection(connection);
      }
      connections.clear();
    },
  };
}
