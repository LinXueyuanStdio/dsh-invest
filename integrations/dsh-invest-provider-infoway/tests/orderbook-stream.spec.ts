import { describe, expect, test, vi } from 'vitest';
import { createInfowayOrderBookStream } from '../src/host/orderbook-stream.ts';
import type { ConnectionInit, DetailResult, DepthSnapshot, StreamSpec } from 'dsh-invest';
import type { InfowayDepthReader } from '../src/host/detail.ts';

function spec(): StreamSpec {
  return {
    key: 'infoway\u0000infoway\u0000stock\u0000BTCUSDT\u00001m\u0000orderbook',
    series: { venue: 'infoway', family: 'stock', symbol: 'BTCUSDT', timeframe: '1m' },
    channel: 'orderbook',
    session: 'regular',
    workspace: '/ws',
  } as StreamSpec;
}

function init(s: StreamSpec): ConnectionInit {
  return {
    connKey: 'infoway#orderbook#BTCUSDT',
    venue: 'infoway',
    specs: [s],
    port: { fetchJson: vi.fn() } as unknown as ConnectionInit['port'],
    signal: new AbortController().signal,
  };
}

const snapshot: DepthSnapshot = { bids: [{ price: 1, volume: 2 }], asks: [{ price: 3, volume: 4 }], asOf: 1 };
const detail = (ok = true): InfowayDepthReader => ({
  accepts: () => true,
  depth: vi.fn(async (): Promise<DetailResult<DepthSnapshot>> => ok
    ? { ok: true, data: snapshot, asOf: 1 }
    : { ok: false, code: 'not-covered', message: '没有源' }),
});

describe('infoway orderbook stream', () => {
  test('caps 只声明 orderbook，connKey 按 symbol 分开', () => {
    const facet = createInfowayOrderBookStream({ detail: detail() });
    expect(facet.caps.channels).toEqual(['orderbook']);
    expect(facet.caps.connKey(spec())).toBe('infoway#orderbook#BTCUSDT');
  });

  test('第一次 depth 成功即给一帧', async () => {
    const facet = createInfowayOrderBookStream({ detail: detail() });
    const driver = await facet.connect(init(spec()));
    const iterator = driver.frames[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toMatchObject({ kind: 'frame', payload: snapshot });
    await driver.close();
  });

  test('不接受该标的时 connect 以 not-covered 失败', async () => {
    const facet = createInfowayOrderBookStream({
      detail: { accepts: () => false, depth: async () => ({ ok: true, data: snapshot, asOf: 1 }) },
    });
    await expect(facet.connect(init(spec()))).rejects.toMatchObject({ code: 'not-covered' });
  });
});
