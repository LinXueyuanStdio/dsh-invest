import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarketStream, type MarketSocketLike } from '../../../src/client/chart/market-stream.ts';
import { setSessionId } from '../../../src/client/session.ts';

/** 可手动触发事件的 socket 替身。 */
class FakeSocket implements MarketSocketLike {
  static last: FakeSocket | undefined;
  readonly sent: string[] = [];
  closed = false;
  private listeners = new Map<string, (event: any) => void>();

  constructor(readonly url: string) {
    FakeSocket.last = this;
  }

  addEventListener(type: string, listener: (event: any) => void): void {
    this.listeners.set(type, listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.fire('close', {});
  }

  fire(type: string, event: unknown): void {
    this.listeners.get(type)?.(event);
  }
}

function stream() {
  const market = createMarketStream({
    url: () => 'ws://test/dsh-invest/stream',
    WebSocketImpl: FakeSocket as unknown as new (url: string) => MarketSocketLike,
    reconnect: { baseMs: 1, maxMs: 1 },
  });
  return { market, socket: () => FakeSocket.last! };
}

describe('Hub /stream 协议', () => {
  beforeEach(() => setSessionId('hub-test'));
  afterEach(() => setSessionId(undefined));
  it('open 后按 Vela 周期发 subscribe，frame 按 id 投递', () => {
    const { market, socket } = stream();
    const bars: unknown[] = [];
    market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', family: 'spot' }, (bar) => bars.push(bar));
    socket().fire('open', {});
    expect(socket().sent.map((one) => JSON.parse(one))).toEqual([
      { op: 'hello', sessionId: 'hub-test' },
      {
      op: 'subscribe', id: 'm1', venue: 'binance', family: 'spot',
      symbol: 'BTCUSDT', timeframe: '60m', channel: 'bars',
    }]);
    socket().fire('message', { data: JSON.stringify({ op: 'frame', id: 'm1', payload: { time: 5, open: 1, high: 2, low: 0.5, close: 1.5 } }) });
    expect(bars).toEqual([{ time: 5, open: 1, high: 2, low: 0.5, close: 1.5 }]);
    market.dispose();
  });

  it('status retrying/down 让 connected 变 false，live 恢复', () => {
    const { market, socket } = stream();
    const states: boolean[] = [];
    market.onStatus((connected) => states.push(connected));
    market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', family: 'spot' }, () => {});
    socket().fire('open', {});
    const id = (JSON.parse(socket().sent[1]!) as { id: string }).id;
    socket().fire('message', { data: JSON.stringify({ op: 'status', id, state: 'retrying' }) });
    expect(market.connected).toBe(false);
    socket().fire('message', { data: JSON.stringify({ op: 'status', id, state: 'live' }) });
    expect(market.connected).toBe(true);
    expect(states).toEqual([false, true, false, true]);
    market.dispose();
  });

  it('session 随 subscribe 帧发出；缺省不带这个字段', () => {
    const { market, socket } = stream();
    market.subscribe({ venue: 'sse', ticker: '510050', timeframe: '60', family: 'stock', session: 'extended' }, () => {});
    market.subscribe({ venue: 'sse', ticker: '510050', timeframe: '60', family: 'stock' }, () => {});
    socket().fire('open', {});
    const frames = socket().sent.map((one) => JSON.parse(one) as Record<string, unknown>);
    expect(frames[1]).toMatchObject({ op: 'subscribe', session: 'extended' });
    expect(frames[2]).not.toHaveProperty('session');
    market.dispose();
  });

  it('传输级 error 不再关掉 socket：只给这一条订阅排重试', () => {
    const { market, socket } = stream();
    market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
    socket().fire('open', {});
    const id = (JSON.parse(socket().sent[1]!) as { id: string }).id;
    const before = socket();
    before.fire('message', { data: JSON.stringify({ op: 'error', id, code: 'upstream-error', message: 'down' }) });
    // 一条坏订阅不该把整页的推送一起打断。
    expect(before.closed).toBe(false);
    expect(market.connected).toBe(true);
    market.dispose();
  });

  it('A 订阅失败时 B 照常收帧；A 只重订自己（同一 id）', () => {
    vi.useFakeTimers();
    try {
      const { market, socket } = stream();
      const aBars: unknown[] = [];
      const bBars: unknown[] = [];
      const errors: string[] = [];
      market.subscribe(
        { venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' },
        (bar) => { aBars.push(bar); },
        (code) => { errors.push(code); },
      );
      market.subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '60' }, (bar) => { bBars.push(bar); });
      socket().fire('open', {});

      const sent = socket().sent.map((one) => JSON.parse(one) as Record<string, unknown>);
      const aId = (sent.find((frame) => frame['op'] === 'subscribe' && frame['symbol'] === 'BTCUSDT') as { id: string }).id;
      const bId = (sent.find((frame) => frame['op'] === 'subscribe' && frame['symbol'] === 'ETHUSDT') as { id: string }).id;

      const current = socket();
      current.fire('message', { data: JSON.stringify({ op: 'error', id: aId, code: 'upstream-error', message: 'down' }) });
      expect(errors).toEqual(['upstream-error']);
      expect(current.closed).toBe(false);

      // B 不受影响：同一条连接、同一个 id 继续收帧。
      current.fire('message', { data: JSON.stringify({ op: 'frame', id: bId, payload: { time: 1, open: 1, high: 1, low: 1, close: 1 } }) });
      expect(bBars).toHaveLength(1);
      expect(aBars).toEqual([]);

      // A 退避后只重发自己那一帧 subscribe。
      vi.advanceTimersByTime(1);
      const aFrames = socket().sent.map((one) => JSON.parse(one) as Record<string, unknown>)
        .filter((frame) => frame['op'] === 'subscribe' && frame['id'] === aId);
      expect(aFrames).toHaveLength(2);
      market.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('error 帧调用 onError；dispose 关连接', () => {
    const { market, socket } = stream();
    const errors: string[] = [];
    market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {}, (code) => errors.push(code));
    socket().fire('open', {});
    const id = (JSON.parse(socket().sent[1]!) as { id: string }).id;
    socket().fire('message', { data: JSON.stringify({ op: 'error', id, code: 'not-covered', message: 'no' }) });
    expect(errors).toEqual(['not-covered']);
    market.dispose();
    expect(socket().closed).toBe(true);
  });
});
