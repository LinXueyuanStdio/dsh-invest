/**
 * 行情推送中心(宿主半)的单测。
 *
 * 这里要钉住的是**多路复用与引用计数**:同一条 `(venue, ticker, timeframe)` 无论
 * 多少个页面/单元格订阅,上游只建一条;最后一个订阅者走了才停。用替身 socket 与
 * 替身 `LiveBars`,所以不碰网络也不碰计时器。
 * @module tests/host/feed/market-stream
 */

import { describe, expect, it, vi } from 'vitest';
import {
  createMarketStreams,
  type MarketLive,
  type MarketLiveSubscription,
} from '../../../src/host/feed/market-stream.ts';
import type { ChannelSocket } from '../../../src/host/channel/server.ts';
import type { LiveBarEvent } from '../../../src/host/feed/live.ts';

/** 一条被造出来的上游订阅。 */
interface LiveSub {
  readonly query: { venue: string; ticker: string; timeframe: string };
  readonly onBar: (event: LiveBarEvent) => void;
  stopped: boolean;
}

/** 一个替身实时源。 */
function fakeLive(): { live: MarketLive; subs: LiveSub[] } {
  const subs: LiveSub[] = [];
  return {
    subs,
    live: {
      subscribe(query, onBar) {
        const sub: LiveSub = { query, onBar, stopped: false };
        subs.push(sub);
        const handle: MarketLiveSubscription = {
          transport: () => 'websocket',
          stop: () => { sub.stopped = true; },
        };
        return handle;
      },
    },
  };
}

/** 一条替身连接。 */
interface FakeSocket {
  readonly sent: Array<Record<string, unknown>>;
  readonly socket: ChannelSocket;
  emit(data: string): void;
  emitClose(): void;
  emitError(error: unknown): void;
  readonly closed: boolean;
}

/** 造一条能记账、能手动推事件的 socket。 */
function fakeSocket(): FakeSocket {
  const sent: Array<Record<string, unknown>> = [];
  let closed = false;
  const handlers: Record<'message' | 'close' | 'error', Array<(value?: unknown) => void>> = {
    message: [],
    close: [],
    error: [],
  };
  const socket: ChannelSocket = {
    send(data) { sent.push(JSON.parse(data) as Record<string, unknown>); },
    close() { closed = true; },
    on(event, listener) {
      if (event === 'message') handlers.message.push(listener as (value?: unknown) => void);
      if (event === 'close') handlers.close.push(listener as (value?: unknown) => void);
      if (event === 'error') handlers.error.push(listener as (value?: unknown) => void);
    },
  };
  return {
    sent,
    socket,
    emit(data) { for (const listener of handlers.message) listener(data); },
    emitClose() { for (const listener of handlers.close) listener(); },
    emitError(error) { for (const listener of handlers.error) listener(error); },
    get closed() { return closed; },
  };
}

/** 一根事件。 */
function eventOf(close: number, transport: 'websocket' | 'polling' = 'websocket'): LiveBarEvent {
  return {
    bar: { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close },
    closed: false,
    transport,
  };
}

/** 造一套中心 + 替身。 */
function makeHub(options: { resolveRoot?: (sessionId?: string) => Promise<string>; warn?: (m: string) => void } = {}) {
  const { live, subs } = fakeLive();
  const resolved: Array<string | undefined> = [];
  const hub = createMarketStreams({
    liveFor: () => live,
    resolveRoot: options.resolveRoot ?? (async (sessionId) => {
      resolved.push(sessionId);
      return '/workspace';
    }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  });
  return { hub, subs, resolved };
}

/** 等一个 tick:订阅要走一次 `resolveRoot` 的异步。 */
async function settle(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

describe('createMarketStreams', () => {
  it('订阅:回 subscribed,上游只建一条,bar 按客户端 id 广播', async () => {
    const { hub, subs } = makeHub();
    const client = fakeSocket();
    hub.attach(client.socket);
    client.emit(JSON.stringify({ topic: 'hello', sessionId: 's1' }));
    client.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();

    expect(subs).toHaveLength(1);
    expect(subs[0]?.query).toEqual({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
    expect(client.sent[0]).toEqual({ topic: 'subscribed', id: 'a', transport: 'websocket' });

    subs[0]!.onBar(eventOf(1.5, 'polling'));
    expect(client.sent[1]).toEqual({
      topic: 'bar',
      id: 'a',
      bar: { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5 },
      closed: false,
      transport: 'polling',
    });
    expect(hub.stats()).toEqual({ clients: 1, subscriptions: 1 });
    hub.stop();
  });

  it('同一 key 的两个客户端共用一条上游;关掉一个仍活着,关掉两个才停', async () => {
    const { hub, subs } = makeHub();
    const first = fakeSocket();
    const second = fakeSocket();
    hub.attach(first.socket);
    hub.attach(second.socket);
    for (const client of [first, second]) {
      client.emit(JSON.stringify({ topic: 'subscribe', id: 'x', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    }
    await settle();
    expect(subs).toHaveLength(1);
    // 复用上游的那条也要有 ack:它自己确实订阅成功了。
    expect(first.sent[0]).toMatchObject({ topic: 'subscribed', id: 'x' });
    expect(second.sent[0]).toMatchObject({ topic: 'subscribed', id: 'x' });

    subs[0]!.onBar(eventOf(1.1));
    expect(first.sent.at(-1)).toMatchObject({ topic: 'bar', id: 'x' });
    expect(second.sent.at(-1)).toMatchObject({ topic: 'bar', id: 'x' });

    first.emitClose();
    expect(subs[0]?.stopped).toBe(false);
    second.emitClose();
    expect(subs[0]?.stopped).toBe(true);
    expect(hub.stats()).toEqual({ clients: 0, subscriptions: 0 });
    hub.stop();
  });

  it('不同工作区不共用上游(代理/数据源可以不同)', async () => {
    const { live, subs } = fakeLive();
    const roots = new Map<string, string>([['a', '/workspace-a'], ['b', '/workspace-b']]);
    const hub = createMarketStreams({
      liveFor: () => live,
      resolveRoot: async (sessionId) => roots.get(sessionId ?? '') ?? '/unknown',
    });
    for (const [sessionId, id] of [['a', 'x'], ['b', 'y']] as const) {
      const client = fakeSocket();
      hub.attach(client.socket);
      client.emit(JSON.stringify({ topic: 'hello', sessionId }));
      client.emit(JSON.stringify({ topic: 'subscribe', id, venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
      await settle();
    }
    expect(subs).toHaveLength(2);
    expect(hub.stats()).toEqual({ clients: 2, subscriptions: 2 });
    hub.stop();
  });

  it('迟到/重连的订阅者立刻拿到最近一根(不用等下一拍)', async () => {
    const { hub, subs } = makeHub();
    const first = fakeSocket();
    hub.attach(first.socket);
    first.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();
    subs[0]!.onBar(eventOf(2));

    const late = fakeSocket();
    hub.attach(late.socket);
    late.emit(JSON.stringify({ topic: 'subscribe', id: 'b', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();
    expect(subs).toHaveLength(1);
    expect(late.sent.map((frame) => frame['topic'])).toEqual(['subscribed', 'bar']);
    expect(late.sent[1]).toMatchObject({ topic: 'bar', id: 'b', bar: { close: 2 } });
    hub.stop();
  });

  it('退订只拆自己那条;换 id 重订阅不会漏引用', async () => {
    const { hub, subs } = makeHub();
    const client = fakeSocket();
    hub.attach(client.socket);
    client.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();
    client.emit(JSON.stringify({ topic: 'subscribe', id: 'b', venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' }));
    await settle();
    expect(subs).toHaveLength(2);

    client.emit(JSON.stringify({ topic: 'unsubscribe', id: 'a' }));
    expect(subs[0]?.stopped).toBe(true);
    expect(subs[1]?.stopped).toBe(false);
    expect(hub.stats()).toEqual({ clients: 1, subscriptions: 1 });
    hub.stop();
  });

  it('hello 的会话交给 resolveRoot;没有 hello 时按无会话解析', async () => {
    const seen: Array<string | undefined> = [];
    const { hub } = makeHub({
      resolveRoot: async (sessionId) => {
        seen.push(sessionId);
        return '/workspace';
      },
    });
    const withHello = fakeSocket();
    hub.attach(withHello.socket);
    withHello.emit(JSON.stringify({ topic: 'hello', sessionId: 's1' }));
    withHello.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();

    const withoutHello = fakeSocket();
    hub.attach(withoutHello.socket);
    withoutHello.emit(JSON.stringify({ topic: 'subscribe', id: 'b', venue: 'coinbase', ticker: 'BTC-USD', timeframe: '60' }));
    await settle();
    expect(seen).toEqual(['s1', undefined]);
    hub.stop();
  });

  it('工作区解析失败 → error 帧,不断连接', async () => {
    const { hub, subs } = makeHub({
      resolveRoot: async () => { throw new Error('sessions 不可用'); },
    });
    const client = fakeSocket();
    hub.attach(client.socket);
    client.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    await settle();
    expect(subs).toHaveLength(0);
    expect(client.sent[0]).toMatchObject({ topic: 'error', id: 'a', code: 'unavailable' });
    expect(client.closed).toBe(false);
    hub.stop();
  });

  it('读不懂的帧 → 断开这条连接(不给半懂的状态)', async () => {
    const warn = vi.fn();
    const { hub } = makeHub({ warn });
    const client = fakeSocket();
    hub.attach(client.socket);
    client.emit('not json');
    expect(client.closed).toBe(true);
    expect(warn).toHaveBeenCalled();
    expect(hub.stats()).toEqual({ clients: 0, subscriptions: 0 });
  });

  it('错误事件/stop() 都收口:所有上游停止、连接关闭', async () => {
    const { hub, subs } = makeHub();
    const first = fakeSocket();
    const second = fakeSocket();
    hub.attach(first.socket);
    hub.attach(second.socket);
    first.emit(JSON.stringify({ topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }));
    second.emit(JSON.stringify({ topic: 'subscribe', id: 'b', venue: 'coinbase', ticker: 'BTC-USD', timeframe: '60' }));
    await settle();
    expect(subs).toHaveLength(2);

    first.emitError(new Error('socket 坏了'));
    expect(first.closed).toBe(true);
    expect(subs[0]?.stopped).toBe(true);
    expect(subs[1]?.stopped).toBe(false);

    hub.stop();
    expect(second.closed).toBe(true);
    expect(subs[1]?.stopped).toBe(true);
  });
});

describe('session 订阅', () => {
  it('regular 与 extended 各建一条上游；session 原样传给 live', async () => {
    const { hub, subs } = makeHub();
    const client = fakeSocket();
    hub.attach(client.socket);
    client.emit(JSON.stringify({
      topic: 'subscribe', id: 'a', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'regular',
    }));
    await settle();
    client.emit(JSON.stringify({
      topic: 'subscribe', id: 'b', venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'extended',
    }));
    await settle();
    expect(subs).toHaveLength(2);
    expect(subs[0]?.query).toMatchObject({ session: 'regular' });
    expect(subs[1]?.query).toMatchObject({ session: 'extended' });
    expect(hub.stats()).toEqual({ clients: 1, subscriptions: 2 });
    hub.stop();
  });
});
