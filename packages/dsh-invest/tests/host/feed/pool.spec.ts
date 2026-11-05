import { afterEach, describe, expect, it } from 'vitest';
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
function harness(options: { maxChannelsPerConnection?: number } = {}) {
  const pool = createChannelPool({
    stream,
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
});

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
});
