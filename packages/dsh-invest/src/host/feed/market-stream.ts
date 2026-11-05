/**
 * 浏览器向的行情推送:一条 WS 上复用多个 `(venue, ticker, timeframe)` 订阅。
 *
 * 为什么要有这一层:Vela 的 `DataProvider.subscribe` 要的是**推送**,而浏览器不能
 * 直连交易所(代理、凭据、限速都在宿主侧)。宿主已经有一条成熟的实时源
 * (`host/feed/live.ts`:WS 优先、失败回退轮询、后台重连),这里只做**多路复用**:
 *
 *  - 同一个 `(venue, ticker, timeframe)` 无论多少个页面/单元格订阅,上游只建**一条**;
 *  - 浏览器连接断开时按引用计数拆订阅(最后一个订阅者走了才停);
 *  - 新订阅者立刻收到**最近一根**(不用等下一次推送才看见价格);
 *
 * 三条边界:
 *  1. **这一层不做去重与收盘判断**:同一根正在形成的 K 线会被推多次,由调用方按
 *     bar 时间推进自己的状态(与 `live.ts` 的分工一致)。
 *  2. **工作区在 `hello` 帧里给**(与动作通道的 `ready.workspace` 同一个信任模型):
 *     宿主据此选该工作区的行情设置/代理;`resolveRoot` 拿不到时退回 env/cwd。
 *  3. **失败是帧,不是异常**:订阅参数不合法、源不可用都回 `error` 帧,浏览器据此
 *     回退自己的轮询;连接级错误只断开这一条连接。
 *
 * @module dsh-invest/host/feed/market-stream
 */

import {
  parseMarketClientFrame,
  serializeMarketHostFrame,
  type MarketHostFrame,
  type MarketTransport,
} from '../../shared/market-stream.ts';
import type { ChannelSocket } from '../channel/server.ts';
import type { LiveBarEvent } from './live.ts';

/** 一条实时订阅(生产实现是 `createLiveBars` 返回的订阅)。 */
export interface MarketLiveSubscription {
  transport(): MarketTransport | string;
  stop(): void;
}

/** 一个工作区的实时源。 */
export interface MarketLive {
  subscribe(
    query: {
      readonly venue: string;
      readonly ticker: string;
      readonly timeframe: string;
      readonly session?: 'regular' | 'extended';
    },
    onBar: (event: LiveBarEvent) => void,
  ): MarketLiveSubscription;
}

/** 推送中心的构造参数。 */
export interface MarketStreamOptions {
  /**
   * 按工作区取实时源。同一个 root 应返回**同一个**实例(调用方自己缓存)——
   * 一个 root 一条 `LiveBars` 才能让订阅集合与设置缓存对齐。
   */
  readonly liveFor: (root: string) => MarketLive;
  /**
   * 把 `hello.sessionId` 解析成工作区根。缺席/解析失败时由调用方退回 env/cwd
   * (与 HTTP 路由同一套解析器)。
   */
  readonly resolveRoot: (sessionId: string | undefined) => Promise<string>;
  /** 诊断出口;同一条连接/订阅的同类失败只报一次。 */
  readonly warn?: (message: string) => void;
}

/** 一条浏览器连接。 */
interface Client {
  readonly socket: ChannelSocket;
  /** 订阅 id → 订阅键。 */
  readonly subscriptions: Map<string, string>;
  /** 解析中的工作区根;`hello` 之前是 undefined。 */
  root: Promise<string> | undefined;
  closed: boolean;
}

/** 一条上游订阅及其引用者。 */
interface Shared {
  readonly query: {
    readonly venue: string;
    readonly ticker: string;
    readonly timeframe: string;
    readonly session?: 'regular' | 'extended';
  };
  readonly live: MarketLiveSubscription;
  /** 订阅键 → 该订阅的浏览器端 id(同一连接可能有多个 id 指向同一条上游)。 */
  readonly clients: Map<Client, Set<string>>;
  /** 最近一根:让新订阅者立刻有价格。 */
  last: LiveBarEvent | undefined;
}

/** 推送中心。 */
export interface MarketStreams {
  /** 接管一条已升级的 WS 连接(宿主 upgrade 处理器调用);返回幂等 detach。 */
  attach(socket: ChannelSocket): () => void;
  /** 停掉所有连接与上游订阅。 */
  stop(): void;
  /** 诊断:连接数与上游订阅数(测试/日志用)。 */
  stats(): { clients: number; subscriptions: number };
}

/**
 * 订阅键:`(工作区, venue, ticker, timeframe)` 决定一条上游订阅。
 *
 * 工作区必须进键:不同工作区可以给同一个 venue 配不同的代理/数据源地址,共用一条
 * 上游会让一边看到另一边的数据(或代理)。
 */
function keyOf(
  root: string,
  query: { venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' },
): string {
  return [root, query.venue, query.ticker, query.timeframe, query.session ?? 'regular'].join('\u0000');
}

/** 传输方式收窄(生产实现返回的是 `LiveTransport`,字符串兜底)。 */
function transportOf(value: string): MarketTransport {
  return value === 'websocket' || value === 'polling' || value === 'connecting' ? value : 'connecting';
}

/**
 * 造一个推送中心。
 * @param options - 工作区 → 实时源、会话 → 工作区、诊断出口。
 * @returns 推送中心。
 */
export function createMarketStreams(options: MarketStreamOptions): MarketStreams {
  const warn = options.warn ?? (() => {});
  const clients = new Set<Client>();
  const shared = new Map<string, Shared>();

  /** 给一条连接发一帧;已关闭的连接静默丢弃。 */
  const send = (client: Client, frame: MarketHostFrame): void => {
    if (client.closed) return;
    try {
      client.socket.send(serializeMarketHostFrame(frame));
    } catch (error) {
      // 发送失败说明连接已经不可用:按关闭处理,避免每根 K 线都抛一次。
      warn(`行情推送发送失败(已断开):${String(error)}`);
      closeClient(client);
    }
  };

  /** 给某个订阅键的所有浏览器端 id 广播一根。 */
  const broadcast = (key: string, event: LiveBarEvent): void => {
    const entry = shared.get(key);
    if (entry === undefined) return;
    entry.last = event;
    for (const [client, ids] of entry.clients) {
      for (const id of ids) {
        send(client, {
          topic: 'bar',
          id,
          bar: event.bar,
          closed: event.closed,
          transport: transportOf(event.transport),
        });
      }
    }
  };

  /** 拿(或建)一条上游订阅。 */
  const sharedFor = (
    client: Client,
    id: string,
    query: {
      venue: string;
      ticker: string;
      timeframe: string;
      session?: 'regular' | 'extended';
    },
    root: string,
  ): Shared => {
    const key = keyOf(root, query);
    let entry = shared.get(key);
    if (entry === undefined) {
      const live = options.liveFor(root);
      const subscription = live.subscribe(query, (event) => { broadcast(key, event); });
      entry = { query, live: subscription, clients: new Map(), last: undefined };
      shared.set(key, entry);
    }
    const ids = entry.clients.get(client) ?? new Set<string>();
    ids.add(id);
    entry.clients.set(client, ids);
    // 每个订阅者都该收到 ack(后加入的那条复用上游,但它自己也订阅成功了)。
    send(client, { topic: 'subscribed', id, transport: transportOf(entry.live.transport()) });
    // 迟到/重连的订阅者立刻拿到最近一根(否则 1h 周期要等一小时才有价)。
    if (entry.last !== undefined) {
      send(client, {
        topic: 'bar',
        id,
        bar: entry.last.bar,
        closed: entry.last.closed,
        transport: transportOf(entry.last.transport),
      });
    }
    return entry;
  };

  /** 减掉一条引用;最后一个走了就停上游订阅。 */
  const release = (client: Client, id: string): void => {
    const key = client.subscriptions.get(id);
    if (key === undefined) return;
    client.subscriptions.delete(id);
    const entry = shared.get(key);
    if (entry === undefined) return;
    const ids = entry.clients.get(client);
    ids?.delete(id);
    if (ids === undefined || ids.size === 0) entry.clients.delete(client);
    if (entry.clients.size === 0) {
      entry.live.stop();
      shared.delete(key);
    }
  };

  /** 断开一条连接:先拆引用,再关 socket。 */
  const closeClient = (client: Client): void => {
    if (client.closed) return;
    client.closed = true;
    for (const id of [...client.subscriptions.keys()]) release(client, id);
    clients.delete(client);
    try {
      client.socket.close();
    } catch {
      // 已经关掉的 socket 再关会抛;这里只关心它不再被使用。
    }
  };

  /** 处理一帧已解析的客户端帧。 */
  const handleFrame = (client: Client, raw: unknown): void => {
    const frame = parseMarketClientFrame(raw);
    if (frame === undefined) {
      // 读不懂的帧说明对面不是这个协议:断开,不给半懂的状态。
      warn('行情推送收到读不懂的帧,已断开这条连接。');
      closeClient(client);
      return;
    }
    if (frame.topic === 'hello') {
      client.root = options.resolveRoot(frame.sessionId);
      return;
    }
    if (frame.topic === 'unsubscribe') {
      release(client, frame.id);
      return;
    }
    // subscribe:先确保工作区根解析完(hello 可能还没到 —— 那也按无会话解析)。
    const root = client.root ?? options.resolveRoot(undefined);
    client.root = root;
    void root.then((resolved) => {
      if (client.closed) return;
      // 同一个 id 重订阅:先拆旧的,否则新 key 会漏掉旧引用。
      release(client, frame.id);
      const entry = sharedFor(client, frame.id, {
        venue: frame.venue,
        ticker: frame.ticker,
        timeframe: frame.timeframe,
        ...(frame.session === undefined ? {} : { session: frame.session }),
      }, resolved);
      client.subscriptions.set(frame.id, keyOf(resolved, entry.query));
    }, (error: unknown) => {
      send(client, {
        topic: 'error',
        id: frame.id,
        code: 'unavailable',
        message: `解析工作区失败:${String(error)}`,
      });
    });
  };

  return {
    attach(socket) {
      const client: Client = { socket, subscriptions: new Map(), root: undefined, closed: false };
      clients.add(client);
      socket.on('message', (data) => { handleFrame(client, data); });
      socket.on('close', () => { closeClient(client); });
      socket.on('error', (error) => {
        warn(`行情推送连接出错:${String(error)}`);
        closeClient(client);
      });
      return () => { closeClient(client); };
    },
    stop() {
      for (const client of [...clients]) closeClient(client);
      for (const entry of [...shared.values()]) entry.live.stop();
      shared.clear();
    },
    stats() {
      return { clients: clients.size, subscriptions: shared.size };
    },
  };
}
