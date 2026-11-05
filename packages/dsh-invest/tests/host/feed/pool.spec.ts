import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChannelPool } from '../../../src/host/feed/pool.ts';
import type { LiveSocket } from '../../../src/host/feed/live.ts';
import type { VenueStream, VenueStreamBatch } from '../../../src/host/feed/streams.ts';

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
  close(): void { this.closed = true; this.onclose?.({}); }
  open(): void { this.onopen?.({}); }
  message(data: unknown): void { this.onmessage?.({ data }); }
  fail(): void { this.onerror?.({}); }
}

const batch: VenueStreamBatch = {
  channel: ({ ticker, timeframe }) => `${ticker.toLowerCase()}@k${timeframe}`,
  url: (channels) => (channels.length === 0 ? undefined : `wss://test/stream?streams=${channels.join('/')}`),
  subscribe: (channels) => ({ method: 'SUBSCRIBE', params: channels }),
  unsubscribe: (channels) => ({ method: 'UNSUBSCRIBE', params: channels }),
  channelOf: (payload) => {
    const name = (payload as { stream?: unknown } | null)?.stream;
    return typeof name === 'string' && name !== '' ? name : undefined;
  },
};

const stream: VenueStream & { readonly batch: VenueStreamBatch } = {
  id: 'test',
  url: () => undefined,
  parse: (payload) => {
    const row = payload as { data?: { close?: number } };
    return [{ bar: { time: 1, open: 1, high: 1, low: 1, close: row.data?.close ?? 1 } }];
  },
  batch,
};

/** 造一个池;`sinkFor` 给某个频道挂一个订阅者,并把收到的东西收集起来。 */
function harness(options: {
  maxChannelsPerConnection?: number;
  stream?: VenueStream & { readonly batch: VenueStreamBatch };
} = {}) {
  const pool = createChannelPool({
    stream: options.stream ?? stream,
    connect: (url) => new FakeSocket(url),
    connectTimeoutMs: 8_000,
    reconnectMinMs: 1_000,
    reconnectMaxMs: 30_000,
    ...options,
  });
  const sinkFor = (name: string) => {
    const seen = { bars: [] as number[], up: 0, down: 0 };
    const handle = pool.attach(
      { query: { venue: 'test', ticker: name, timeframe: '1' }, channel: `${name}@k1` },
      {
        bars: (items) => { for (const item of items) seen.bars.push(item.bar.close); },
        up: () => { seen.up += 1; },
        down: () => { seen.down += 1; },
      },
    );
    return { handle, seen };
  };
  return { pool, sinkFor };
}

afterEach(() => {
  FakeSocket.instances.length = 0;
  vi.useRealTimers();
});

/** 控制帧是按 tick 合并的(setTimeout 0):断言前让出一轮宏任务。 */
const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('channel pool', () => {
  it('两个频道共用一条连接(URL 带的是建连那一刻的集合,后来者由帧补上)', () => {
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    sinkFor('eth');
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]!.url).toBe('wss://test/stream?streams=btc@k1');
    pool.stop();
  });

  it('帧按频道派发,没有订阅者的频道帧被丢弃', () => {
    const { pool, sinkFor } = harness();
    const btc = sinkFor('btc');
    const eth = sinkFor('eth');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.message({ stream: 'btc@k1', data: { close: 10 } });
    socket.message({ stream: 'eth@k1', data: { close: 20 } });
    socket.message({ stream: 'nobody@k1', data: { close: 30 } });
    expect(btc.seen.bars).toEqual([10]);
    expect(eth.seen.bars).toEqual([20]);
    pool.stop();
  });

  it('attach 同步播种:连接已开 → up;还在握手 → 不回调(等 open)', () => {
    const { pool, sinkFor } = harness();
    const first = sinkFor('btc');
    expect(first.seen.up).toBe(0);
    expect(first.seen.down).toBe(0);
    FakeSocket.instances[0]!.open();
    expect(first.seen.up).toBe(1);
    const late = sinkFor('eth');
    expect(late.seen.up).toBe(1);
    expect(late.seen.down).toBe(0);
    pool.stop();
  });

  it('同一个频道两个订阅者:都收帧;最后一个走了才关连接', () => {
    const { pool, sinkFor } = harness();
    const one = sinkFor('btc');
    const two = sinkFor('btc');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.message({ stream: 'btc@k1', data: { close: 7 } });
    expect(one.seen.bars).toEqual([7]);
    expect(two.seen.bars).toEqual([7]);
    one.handle.stop();
    expect(socket.closed).toBe(false);
    two.handle.stop();
    expect(socket.closed).toBe(true);
    pool.stop();
  });

  it('连接已开时新增频道:发一帧 SUBSCRIBE,不重建连接', async () => {
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    sinkFor('eth');
    await settle();
    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'SUBSCRIBE', params: ['eth@k1'] });
    pool.stop();
  });

  it('握手期间新增的频道:open 之后补发一帧,不重连', () => {
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    sinkFor('eth');
    const socket = FakeSocket.instances[0]!;
    expect(socket.sent).toHaveLength(0);
    socket.open();
    expect(FakeSocket.instances).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'SUBSCRIBE', params: ['eth@k1'] });
    pool.stop();
  });

  it('退订只在最后一个订阅者离开时发一帧;移除后又挂回来不发 UNSUBSCRIBE', async () => {
    const { pool, sinkFor } = harness();
    const one = sinkFor('btc');
    sinkFor('eth');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.sent.length = 0;

    // 同一 flush 周期里「删了又加」:净效果是没变。
    one.handle.stop();
    const again = sinkFor('btc');
    await settle();
    expect(socket.sent).toHaveLength(0);

    // 真正走掉一个:还有别人在,不发。
    const two = sinkFor('btc');
    again.handle.stop();
    await settle();
    expect(socket.sent).toHaveLength(0);
    two.handle.stop();
    await settle();
    expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'UNSUBSCRIBE', params: ['btc@k1'] });
    pool.stop();
  });

  it('超过每连接上限:同一 venue 开第二条连接,频道不丢', () => {
    const { pool, sinkFor } = harness({ maxChannelsPerConnection: 2 });
    sinkFor('a');
    sinkFor('b');
    sinkFor('c');
    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=c@k1');
    pool.stop();
  });

  it('没有 subscribe 的流:连接开了之后新频道另开一条', () => {
    const noSubscribe: VenueStream & { readonly batch: VenueStreamBatch } = {
      ...stream,
      batch: { ...batch, subscribe: undefined },
    };
    const { pool, sinkFor } = harness({ stream: noSubscribe });
    sinkFor('a');
    FakeSocket.instances[0]!.open();
    sinkFor('b');
    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=b@k1');
    pool.stop();
  });

  it('没有 subscribe 的流:握手期间挂上来的频道也另开一条(不许静默丢)', () => {
    const noSubscribe: VenueStream & { readonly batch: VenueStreamBatch } = {
      ...stream,
      batch: { ...batch, subscribe: undefined },
    };
    const { pool, sinkFor } = harness({ stream: noSubscribe });
    sinkFor('a');
    sinkFor('b');
    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=b@k1');
    pool.stop();
  });

  it('provider 的 channelOf 抛错:只丢这一帧,不炸掉连接', () => {
    const throwing: VenueStream & { readonly batch: VenueStreamBatch } = {
      ...stream,
      batch: { ...batch, channelOf: () => { throw new Error('boom'); } },
    };
    const { pool, sinkFor } = harness({ stream: throwing });
    const btc = sinkFor('btc');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    expect(() => socket.message({ stream: 'btc@k1', data: { close: 1 } })).not.toThrow();
    expect(btc.seen.bars).toEqual([]);
    pool.stop();
  });

  it('provider 的 subscribe 抛错:不炸掉,也不把频道记成已订阅', async () => {
    const throwing: VenueStream & { readonly batch: VenueStreamBatch } = {
      ...stream,
      batch: { ...batch, subscribe: () => { throw new Error('boom'); } },
    };
    const { pool, sinkFor } = harness({ stream: throwing });
    sinkFor('btc');
    FakeSocket.instances[0]!.open();
    expect(() => sinkFor('eth')).not.toThrow();
    await settle();
    pool.stop();
  });

  it('连接失败:所有订阅者立刻 down,只起一条重连,重连按当前集合重建 URL', () => {
    vi.useFakeTimers();
    const { pool, sinkFor } = harness();
    const btc = sinkFor('btc');
    const eth = sinkFor('eth');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.sent.length = 0;

    socket.fail();
    expect(btc.seen.down).toBe(1);
    expect(eth.seen.down).toBe(1);

    // 退避 1s 后只重连一次(不是每个订阅一条)。
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=btc@k1/eth@k1');

    // 期间没有新增频道 ⇒ open 之后一帧都不发,并 up。
    FakeSocket.instances[1]!.open();
    expect(FakeSocket.instances[1]!.sent).toHaveLength(0);
    expect(btc.seen.up).toBe(2);
    pool.stop();
  });

  it('退避期间挂上来的订阅立刻拿到 down,不会停在 connecting', () => {
    vi.useFakeTimers();
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    FakeSocket.instances[0]!.open();
    FakeSocket.instances[0]!.fail();
    vi.advanceTimersByTime(10);

    const late = sinkFor('eth');
    expect(late.seen.down).toBe(1);
    expect(late.seen.up).toBe(0);
    pool.stop();
  });

  it('stop() 清掉重连定时器与 socket', () => {
    vi.useFakeTimers();
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    FakeSocket.instances[0]!.open();
    FakeSocket.instances[0]!.fail();
    pool.stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('socket 已关闭时 flush 不抛(控制帧在关闭后落地)', () => {
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.close();
    expect(() => sinkFor('eth')).not.toThrow();
    pool.stop();
  });
});
