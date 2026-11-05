import { WebSocket as WsWebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLiveBars,
  type LiveBarsOptions,
  type LiveSocket,
} from '../../../src/host/feed/live.ts';
import type { FeedBar } from '../../../src/host/feed/index.ts';
import type { VenueStream } from '../../../src/host/feed/streams.ts';
import { sleep, stallingEndpoint } from './stalling-endpoint.ts';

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
  const subscribe = (
    query: { venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' } = {
      venue: 'binance',
      ticker: 'BTCUSDT',
      timeframe: '1',
    },
  ) => live.subscribe(query, (event) => { events.push(event); });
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

/*
 * 回归:桌面宿主把未捕获异常当致命错误(DSH Host 直接退出,整个窗口断连),
 * 所以「握手还没完成就关掉 socket」必须在插件里把 abort 错误吃掉。
 *
 * 真实 ws 在 CONNECTING 上 close() 会把 "WebSocket was closed before the
 * connection was established" 排进下一次 nextTick 的 'error' 事件 —— close()
 * 外面的 try/catch 抓不到它,只有还留着一个 error 监听器才接得住。
 */
describe('握手阶段的关闭不该把宿主炸掉', () => {
  it('stop() 关掉还在握手的 socket 时不产生未捕获错误', async () => {
    const endpoint = await stallingEndpoint();
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown): void => { uncaught.push(error); };
    process.on('uncaughtException', onUncaught);
    try {
      const live = createLiveBars({
        bars: async () => [BAR],
        streams: [stream],
        connect: (url) => new WsWebSocket(url) as unknown as LiveSocket,
        pollIntervalMs: 60_000,
        connectTimeoutMs: 60_000,
        warn: () => {},
      });
      live.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {}).stop();
      await sleep(50);
      expect(uncaught).toEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
      await endpoint.close();
    }
  });

  it('connect 在 stop 之后才返回时，迟到的 socket 关掉也不抛', async () => {
    const endpoint = await stallingEndpoint();
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown): void => { uncaught.push(error); };
    process.on('uncaughtException', onUncaught);
    try {
      // 宿主侧 connect 是 async(要读工作区设置选代理):subscribe 返回时 socket
      // 还没建好,stop() 会在 await 之后走「这一枪已作废」的关闭分支。
      const live = createLiveBars({
        bars: async () => [BAR],
        streams: [stream],
        connect: async (url) => new WsWebSocket(url) as unknown as LiveSocket,
        pollIntervalMs: 60_000,
        connectTimeoutMs: 60_000,
        warn: () => {},
      });
      live.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {}).stop();
      await sleep(80);
      expect(uncaught).toEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
      await endpoint.close();
    }
  });
});

describe('轮询回退的退避', () => {
  it('连续失败后间隔翻倍,成功一次回到原节奏', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const live = createLiveBars({
      // 前三次失败,第四次成功。
      bars: async () => {
        calls += 1;
        if (calls <= 3) throw new Error('boom');
        return [{ time: 1, open: 1, high: 1, low: 1, close: 1 }];
      },
      // 没有推送描述 = 直接轮询。
      streams: [],
      pollIntervalMs: 1_000,
      warn: () => { /* 失败是预期内的 */ },
    });
    const subscription = live.subscribe({ venue: 'x', ticker: 'T', timeframe: '1' }, () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);

    // 第 1 次失败后:下一次仍是 1 秒(2^0)。
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(2);

    // 第 2 次失败后:2 秒。1 秒时不该有第三枪。
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(3);

    // 第 3 次失败后:4 秒;第 4 枪成功,随后回到 1 秒。
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(4);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(5);
    subscription.stop();
  });
});

describe('session 在轮询回退里', () => {
  it('session 原样传给 bars 查询', async () => {
    vi.useFakeTimers();
    const { live, polled } = harness({ connect: () => { throw new Error('boom'); } });
    const subscription = live.subscribe(
      { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'extended' },
      () => {},
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(polled[0]).toMatchObject({ session: 'extended' });
    subscription.stop();
  });
});

/** 一条带合并能力的推送描述。 */
const pooledStream: VenueStream = {
  ...stream,
  batch: {
    channel: ({ ticker, timeframe }) => `${ticker.toLowerCase()}@k${timeframe}`,
    url: (channels) => (channels.length === 0 ? undefined : `wss://example.test/stream?streams=${channels.join('/')}`),
    subscribe: (channels) => ({ method: 'SUBSCRIBE', params: channels }),
    unsubscribe: (channels) => ({ method: 'UNSUBSCRIBE', params: channels }),
    channelOf: (payload) => {
      const name = (payload as { stream?: unknown } | null)?.stream;
      return typeof name === 'string' && name !== '' ? name : undefined;
    },
  },
};

describe('batch 流走连接池', () => {
  it('batch 流:两条不同序列共用一个 socket', () => {
    const { live, subscribe } = harness({ streams: [pooledStream] });
    subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
    subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' });
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]!.url).toBe('wss://example.test/stream?streams=btcusdt@k1');
    // 握手期间挂上来的那条用一帧补上,不重连。
    FakeSocket.instances[0]!.open();
    expect(JSON.parse(FakeSocket.instances[0]!.sent[0]!))
      .toEqual({ method: 'SUBSCRIBE', params: ['ethusdt@k1'] });
    live.stopAll();
  });

  it('batch 流断线:transport 回 polling 并开始轮询;重连后回 websocket', async () => {
    vi.useFakeTimers();
    const { live, polled, subscribe } = harness({ streams: [pooledStream] });
    const handle = subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    expect(handle.transport()).toBe('websocket');

    socket.fail();
    expect(handle.transport()).toBe('polling');

    // 异步推进:池的退避 1s + 那一拍轮询的微任务。
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.instances[1]!.open();
    expect(handle.transport()).toBe('websocket');
    expect(polled.length).toBeGreaterThan(0);
    live.stopAll();
  });

  it('同一频道被 regular 与 extended 各订一次:一个 socket,两条订阅都收,最后一个走了才断', () => {
    const { live, events, subscribe } = harness({ streams: [pooledStream] });
    const regular = subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'regular' });
    const extended = subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', session: 'extended' });
    expect(FakeSocket.instances).toHaveLength(1);
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.message({ stream: 'btcusdt@k1', close: 5 });
    expect(events.filter((event) => event.bar.close === 5)).toHaveLength(2);
    regular.stop();
    expect(socket.closed).toBe(false);
    extended.stop();
    expect(socket.closed).toBe(true);
    live.stopAll();
  });

  it('池重连成功后,再断线时的回退轮询从基础节奏开始(不继承升级过的退避)', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const live = createLiveBars({
      bars: async () => { calls += 1; throw new Error('boom'); },
      streams: [pooledStream],
      connect: (url) => new FakeSocket(url),
      pollIntervalMs: 5_000,
      connectTimeoutMs: 60_000,
      reconnectMinMs: 1_000,
      reconnectMaxMs: 30_000,
      warn: () => {},
    });
    const handle = live.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    FakeSocket.instances[0]!.open();
    FakeSocket.instances[0]!.fail();
    // 第一次失败后:立刻一拍,之后 5 秒一拍(退避还没升级)。
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(2);
    expect(FakeSocket.instances).toHaveLength(2);

    // 池重连成功 ⇒ transport 回 websocket,退避清零。
    FakeSocket.instances[1]!.open();
    expect(handle.transport()).toBe('websocket');
    FakeSocket.instances[1]!.fail();
    expect(handle.transport()).toBe('polling');

    // 清零之后:立刻一拍 + 5 秒一拍;没有清零的话这里只会有一拍。
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(4);
    live.stopAll();
  });

  it('非 batch 流仍然一条订阅一条 socket', () => {
    const { live, subscribe } = harness();
    subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
    subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' });
    expect(FakeSocket.instances).toHaveLength(2);
    live.stopAll();
  });
});
