import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLiveBars,
  type LiveBarsOptions,
  type LiveSocket,
} from '../../../src/host/feed/live.ts';
import type { FeedBar } from '../../../src/host/feed/index.ts';
import type { VenueStream } from '../../../src/host/feed/streams.ts';

/** 一个可以手动驱动事件的 socket。 */
class FakeSocket implements LiveSocket {
  static readonly instances: FakeSocket[] = [];
  readonly url: string;
  readonly sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string): void { this.sent.push(data); }

  close(): void {
    this.closed = true;
    this.onclose?.({});
  }

  open(): void { this.onopen?.({}); }
  message(data: unknown): void { this.onmessage?.({ data }); }
  fail(): void { this.onerror?.({}); }
}

/** 每根 bar 的假行情。 */
const BAR: FeedBar = { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 };

/** 一条只认 `binance` 的推送描述。 */
const stream: VenueStream = {
  id: 'binance',
  url: (query) => `wss://example.test/ws/${query.ticker.toLowerCase()}@kline_${query.timeframe}`,
  parse: (payload) => {
    const record = payload as { close?: number; closed?: boolean };
    return [{ bar: { ...BAR, close: record.close ?? 1.5 }, closed: record.closed === true }];
  },
};

/** 造一个 live 源并把事件收集起来。 */
function harness(options: Partial<LiveBarsOptions> = {}) {
  const events: Array<{ bar: FeedBar; closed: boolean; transport: string }> = [];
  const polled: Array<{ venue: string; ticker: string; timeframe: string; limit: number }> = [];
  const warnings: string[] = [];
  const live = createLiveBars({
    bars: async (query) => {
      polled.push(query);
      return [BAR];
    },
    streams: [stream],
    connect: (url) => new FakeSocket(url),
    pollIntervalMs: 5_000,
    connectTimeoutMs: 8_000,
    reconnectMinMs: 1_000,
    reconnectMaxMs: 30_000,
    warn: (message) => { warnings.push(message); },
    ...options,
  });
  const subscribe = (query = { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }) =>
    live.subscribe(query, (event) => { events.push(event); });
  return { live, events, polled, warnings, subscribe };
}

afterEach(() => {
  FakeSocket.instances.length = 0;
  vi.useRealTimers();
});

describe('WebSocket 优先', () => {
  it('连上就是 websocket，消息按帧解码', () => {
    const { subscribe, polled } = harness();
    const subscription = subscribe();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('no socket');
    expect(subscription.transport()).toBe('connecting');
    socket.open();
    expect(subscription.transport()).toBe('websocket');
    socket.message({ close: 2.5 });
    expect(subscription.transport()).toBe('websocket');
    // 打开后不再轮询。
    expect(polled).toHaveLength(0);
  });

  it('把 bar 与「已收盘」原样交给订阅者', () => {
    const { subscribe, events } = harness();
    subscribe();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('no socket');
    socket.open();
    socket.message({ close: 2.5, closed: true });
    expect(events).toEqual([{
      bar: { ...BAR, close: 2.5 },
      closed: true,
      transport: 'websocket',
    }]);
  });

  it('连上后先发订阅帧（Hyperliquid 这类 URL 不自带频道）', () => {
    const subscribeStream: VenueStream = {
      id: 'hyperliquid',
      url: () => 'wss://example.test/ws',
      subscribe: (query) => ({ method: 'subscribe', coin: query.ticker }),
      parse: () => [{ bar: BAR }],
    };
    const { subscribe } = harness({ streams: [subscribeStream] });
    subscribe({ venue: 'hyperliquid', ticker: 'BTC', timeframe: '1' });
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('no socket');
    socket.open();
    expect(socket.sent).toEqual([JSON.stringify({ method: 'subscribe', coin: 'BTC' })]);
  });
});

describe('回退 HTTP 轮询', () => {
  it('连接抛错时立刻轮询，并在后台继续重连', async () => {
    vi.useFakeTimers();
    const { subscribe, events, polled, warnings } = harness({
      connect: () => { throw new Error('boom'); },
    });
    const subscription = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    expect(subscription.transport()).toBe('polling');
    expect(polled.length).toBeGreaterThan(0);
    expect(events[0]?.transport).toBe('polling');
    expect(warnings.join('\n')).toContain('回退 HTTP 轮询');
  });

  it('握手超时按失败处理', async () => {
    vi.useFakeTimers();
    const { subscribe, polled } = harness();
    const subscription = subscribe();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(subscription.transport()).toBe('polling');
    expect(polled.length).toBeGreaterThan(0);
  });

  it('重连成功后停掉轮询，传输方式回到 websocket', async () => {
    vi.useFakeTimers();
    const { subscribe, polled } = harness();
    const subscription = subscribe();
    const first = FakeSocket.instances[0];
    if (first === undefined) throw new Error('no socket');
    first.open();
    first.fail();
    expect(subscription.transport()).toBe('polling');
    await vi.advanceTimersByTimeAsync(1_000);
    const second = FakeSocket.instances[1];
    if (second === undefined) throw new Error('no reconnect');
    second.open();
    expect(subscription.transport()).toBe('websocket');
    const before = polled.length;
    // 轮询计时器已经停掉:再走 10 秒也不该多一次请求。
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polled.length).toBe(before);
  });

  it('没有推送描述的 venue 直接轮询，且不空试连接', async () => {
    vi.useFakeTimers();
    const { subscribe, polled } = harness();
    const subscription = subscribe({ venue: 'coinbase', ticker: 'BTC-USD', timeframe: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(subscription.transport()).toBe('polling');
    expect(FakeSocket.instances).toHaveLength(0);
    expect(polled[0]).toMatchObject({ venue: 'coinbase', ticker: 'BTC-USD', limit: 1 });
  });

  it('周期拼不出频道时也直接轮询', async () => {
    vi.useFakeTimers();
    const narrow: VenueStream = {
      ...stream,
      url: (query) => (query.timeframe === '1' ? `wss://example.test/${query.timeframe}` : undefined),
    };
    const { subscribe } = harness({ streams: [narrow] });
    const subscription = subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(subscription.transport()).toBe('polling');
    expect(FakeSocket.instances).toHaveLength(0);
  });
});

describe('异步 connect（宿主按设置选代理）', () => {
  it('await 之后仍然把连接用上', async () => {
    vi.useFakeTimers();
    const { subscribe } = harness({ connect: async (url) => new FakeSocket(url) });
    const subscription = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.instances).toHaveLength(1);
    FakeSocket.instances[0]?.open();
    expect(subscription.transport()).toBe('websocket');
  });

  it('connect 还没返回就 stop：回来的 socket 立刻关掉', async () => {
    let resolve: ((socket: LiveSocket) => void) | undefined;
    const { subscribe } = harness({
      connect: () => new Promise<LiveSocket>((done) => { resolve = done; }),
    });
    const subscription = subscribe();
    subscription.stop();
    const late = new FakeSocket('wss://late');
    resolve?.(late);
    await Promise.resolve();
    await Promise.resolve();
    expect(late.closed).toBe(true);
  });
});

describe('停止与诊断', () => {
  it('stop 关掉 socket、清掉计时器，之后不再收到事件', async () => {
    vi.useFakeTimers();
    const { subscribe, events } = harness();
    const subscription = subscribe();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('no socket');
    socket.open();
    subscription.stop();
    expect(socket.closed).toBe(true);
    socket.message({ close: 9 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events).toHaveLength(0);
  });

  it('transports 报出每条订阅的传输方式', async () => {
    vi.useFakeTimers();
    const { live, subscribe } = harness();
    subscribe();
    subscribe({ venue: 'coinbase', ticker: 'BTC-USD', timeframe: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.transports()).toEqual([
      { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', transport: 'connecting' },
      { venue: 'coinbase', ticker: 'BTC-USD', timeframe: '1', transport: 'polling' },
    ]);
    live.stopAll();
    expect(live.transports()).toEqual([]);
  });

  it('订阅者抛错不影响后续帧', () => {
    const received: number[] = [];
    const live = createLiveBars({
      bars: async () => [BAR],
      streams: [stream],
      connect: (url) => new FakeSocket(url),
      warn: () => {},
    });
    live.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, (event) => {
      received.push(event.bar.close);
      throw new Error('consumer bug');
    });
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('no socket');
    socket.open();
    socket.message({ close: 2 });
    socket.message({ close: 3 });
    expect(received).toEqual([2, 3]);
  });
});
