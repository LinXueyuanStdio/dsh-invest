/**
 * 浏览器侧行情推送连接的单测。
 *
 * 用替身 WebSocket,所以能逐条钉住:**订阅先于连接**、**重连后重订阅**、
 * **连不上要能被上层看见**(provider 据此回退轮询)、**退订/销毁不再重连**。
 * @module tests/client/chart/market-stream
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMarketStream,
  hubStreamUrl,
  resetSharedMarketStream,
  sharedMarketStream,
  type MarketSocketLike,
} from '../../../src/client/chart/market-stream.ts';
import { resetSharedDataStream } from '../../../src/client/data-stream.ts';
import { setSessionId } from '../../../src/client/session.ts';

/** 一条替身 socket。 */
class FakeSocket implements MarketSocketLike {
  static readonly created: FakeSocket[] = [];
  readonly url: string;
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;
  private readonly handlers: Record<'open' | 'message' | 'close' | 'error', Array<(event: any) => void>> = {
    open: [],
    message: [],
    close: [],
    error: [],
  };

  constructor(url: string) {
    this.url = url;
    FakeSocket.created.push(this);
  }

  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void {
    this.handlers[type].push(listener);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.emit('close');
  }

  /** 手动触发一个事件(替身专用)。 */
  emit(type: 'open' | 'message' | 'close' | 'error', event: unknown = {}): void {
    for (const listener of [...this.handlers[type]]) listener(event);
  }

  /** 收一帧宿主发来的数据。 */
  receive(frame: unknown): void {
    this.emit('message', { data: JSON.stringify(frame) });
  }
}

/** 最近一条 socket。 */
function last(): FakeSocket {
  return FakeSocket.created.at(-1)!;
}

beforeEach(() => {
  FakeSocket.created.length = 0;
  // Hub 在会话就绪前不发帧；单测需要一个会话，个别用例再覆盖。
  setSessionId('session-test');
});

afterEach(() => {
  vi.useRealTimers();
  // 门面只释放自己的 series；页面连接由数据面单例自己的 reset 收口（R19）。
  resetSharedMarketStream();
  resetSharedDataStream();
});

describe('createMarketStream', () => {
  it('订阅先于连接:连上后先发 hello(带会话)再补发订阅帧', () => {
    setSessionId('session-a');
    const stream = createMarketStream({ url: () => 'ws://x/dsh-invest/market', WebSocketImpl: FakeSocket });
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    expect(FakeSocket.created).toHaveLength(1);
    expect(stream.connected).toBe(false);

    last().emit('open');
    expect(stream.connected).toBe(true);
    expect(last().sent[0]).toEqual({ op: 'hello', sessionId: 'session-a' });
    expect(last().sent[1]).toMatchObject({
      op: 'subscribe', venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
    });
    stream.dispose();
  });

  it('Hub 帧:hello 带会话，subscribe 带 family/symbol/channel', () => {
    setSessionId('session-hub');
    const stream = createMarketStream({ url: () => 'ws://x/dsh-invest/stream', WebSocketImpl: FakeSocket });
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', family: 'spot' }, () => {});
    last().emit('open');
    expect(last().sent[0]).toEqual({ op: 'hello', sessionId: 'session-hub' });
    expect(last().sent[1]).toMatchObject({
      op: 'subscribe', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '60m', channel: 'bars',
    });
    stream.dispose();
  });

  it('bar 帧按订阅 id 路由给 onBar;未知 id 忽略', () => {
    const stream = createMarketStream({ url: () => 'ws://x/market', WebSocketImpl: FakeSocket });
    const bars: unknown[] = [];
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, (bar) => { bars.push(bar); });
    last().emit('open');
    const subscribed = last().sent[1] as { id: string };
    last().receive({
      op: 'frame',
      id: subscribed.id,
      payload: { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    });
    last().receive({ op: 'frame', id: 'nope', payload: { time: 1, open: 1, high: 1, low: 1, close: 1 } });
    expect(bars).toEqual([{ time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }]);
    stream.dispose();
  });

  it('退订发 unsubscribe 帧', () => {
    const stream = createMarketStream({ url: () => 'ws://x/market', WebSocketImpl: FakeSocket });
    const off = stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    last().emit('open');
    const subscribed = last().sent[1] as { id: string };
    off();
    expect(last().sent.at(-1)).toEqual({ op: 'unsubscribe', id: subscribed.id });
    stream.dispose();
  });

  it('断线后按当前订阅集重订阅(重连成功)', () => {
    vi.useFakeTimers();
    const stream = createMarketStream({
      url: () => 'ws://x/dsh-invest/stream',
      WebSocketImpl: FakeSocket,
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    last().emit('open');
    const first = last();
    first.emit('close');
    expect(stream.connected).toBe(false);

    vi.advanceTimersByTime(20);
    expect(FakeSocket.created).toHaveLength(2);
    last().emit('open');
    expect(last().sent[0]).toMatchObject({ op: 'hello' });
    expect(last().sent[1]).toMatchObject({ op: 'subscribe', venue: 'binance', symbol: 'BTCUSDT' });
    stream.dispose();
  });

  it('dispose 之后不再重连,也不再收帧', () => {
    vi.useFakeTimers();
    const stream = createMarketStream({
      url: () => 'ws://x/dsh-invest/stream',
      WebSocketImpl: FakeSocket,
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const bars: unknown[] = [];
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, (bar) => { bars.push(bar); });
    last().emit('open');
    const socket = last();
    stream.dispose();
    socket.receive({ op: 'frame', id: 'm1', payload: { time: 1, open: 1, high: 1, low: 1, close: 1 } });
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.created).toHaveLength(1);
    expect(bars).toEqual([]);
  });

  it('onStatus 立即给当前值,并在连接变化时通知(provider 靠它回退轮询)', () => {
    const stream = createMarketStream({ url: () => 'ws://x/market', WebSocketImpl: FakeSocket });
    const seen: boolean[] = [];
    const off = stream.onStatus((connected) => { seen.push(connected); });
    expect(seen).toEqual([false]);
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    last().emit('open');
    expect(seen).toEqual([false, true]);
    last().emit('close');
    expect(seen).toEqual([false, true, false]);
    off();
    stream.dispose();
  });

  it('error 帧转成 onError(宿主明确拒绝这条订阅)', () => {
    const stream = createMarketStream({ url: () => 'ws://x/market', WebSocketImpl: FakeSocket });
    const errors: string[][] = [];
    stream.subscribe(
      { venue: 'myapi', ticker: 'X', timeframe: '60' },
      () => {},
      (code, message) => { errors.push([code, message]); },
    );
    last().emit('open');
    const subscribed = last().sent[1] as { id: string };
    last().receive({ op: 'error', id: subscribed.id, code: 'not-covered', message: '没有目录' });
    expect(errors).toEqual([['not-covered', '没有目录']]);
    stream.dispose();
  });

  it('没有 WebSocket 的环境:不建连接,状态恒 false(provider 会一直轮询)', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    // 显式传 undefined:与真正没有 WebSocket 的环境同一条分支。
    delete globalWithWs.WebSocket;
    try {
      const stream = createMarketStream({ url: () => 'ws://x/market' });
      const seen: boolean[] = [];
      stream.onStatus((connected) => { seen.push(connected); });
      stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
      expect(seen).toEqual([false]);
      expect(stream.connected).toBe(false);
      stream.dispose();
    } finally {
      if (original !== undefined) globalWithWs.WebSocket = original;
    }
  });
});

describe('页面级单例与端点', () => {
  it('Hub 端点由 location 推出；会话不进 URL（在 hello 帧里）', () => {
    setSessionId('session-b');
    expect(hubStreamUrl()).toBe(`ws://${location.host}/dsh-invest/stream`);
  });

  it('sharedMarketStream 只建一次;reset 之后是新的', () => {
    const first = sharedMarketStream();
    expect(sharedMarketStream()).toBe(first);
    resetSharedMarketStream();
    expect(sharedMarketStream()).not.toBe(first);
  });

  it('dispose 只释放门面自己的 series；页面连接归 DataStream（不会拿回已销毁的门面）', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    globalWithWs.WebSocket = FakeSocket;
    FakeSocket.created.length = 0;
    try {
      const first = sharedMarketStream();
      first.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      expect(FakeSocket.created).toHaveLength(1);
      last().emit('open');
      first.dispose();
      // 只退掉自己那条订阅；socket 不关，同页面的 dataset 订阅还要用它。
      expect(last().sent.at(-1)).toEqual({ op: 'unsubscribe', id: expect.any(String) });
      expect(last().closed).toBe(false);

      const second = sharedMarketStream();
      expect(second).not.toBe(first);
      second.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      // 门面换了，页面连接没换：迁移前这里会再建一条。
      expect(FakeSocket.created).toHaveLength(1);
      expect(last().sent.at(-1)).toMatchObject({ op: 'subscribe', venue: 'binance' });

      // 页面级连接由装配方收口；之后门面解析到新连接（不是静默 no-op）。
      resetSharedDataStream();
      const third = sharedMarketStream();
      expect(third).toBe(second);
      third.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      expect(FakeSocket.created).toHaveLength(2);
      third.dispose();
      expect(sharedMarketStream()).not.toBe(third);
    } finally {
      if (original === undefined) delete globalWithWs.WebSocket;
      else globalWithWs.WebSocket = original;
    }
  });

  it('sharedMarketStream 走 Hub 端点与 Hub 帧', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    globalWithWs.WebSocket = FakeSocket;
    FakeSocket.created.length = 0;
    setSessionId('session-shared');
    try {
      const stream = sharedMarketStream();
      stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      expect(last().url).toBe(`ws://${location.host}/dsh-invest/stream`);
      last().emit('open');
      expect(last().sent[1]).toMatchObject({ op: 'subscribe', family: 'spot', symbol: 'BTCUSDT' });
    } finally {
      if (original === undefined) delete globalWithWs.WebSocket;
      else globalWithWs.WebSocket = original;
    }
  });
});

describe('subscribe 的 session', () => {
  it('订阅帧带 session；缺省不带', () => {
    const stream = createMarketStream({ url: () => 'ws://x/market', WebSocketImpl: FakeSocket });
    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'extended' }, () => {});
    last().emit('open');
    expect(last().sent[1]).toMatchObject({ op: 'subscribe', session: 'extended' });

    stream.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    expect(last().sent[2]).not.toHaveProperty('session');
    stream.dispose();
  });
});
