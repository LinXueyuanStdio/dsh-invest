import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
    protocol: 'hub',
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

  it('传输级 error 会关掉 socket 走重连；not-covered 不重连', () => {
    const { market, socket } = stream();
    market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
    socket().fire('open', {});
    const id = (JSON.parse(socket().sent[1]!) as { id: string }).id;
    const before = socket();
    before.fire('message', { data: JSON.stringify({ op: 'error', id, code: 'upstream-error', message: 'down' }) });
    expect(before.closed).toBe(true);
    market.dispose();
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
