import { describe, expect, test, vi } from 'vitest';
import { createEastmoneyOrderBookStream } from '../src/host/orderbook-stream.ts';
import type { ConnectionInit, DetailResult, DepthSnapshot, StreamSpec } from 'dsh-invest';

function spec(): StreamSpec {
  return {
    key: 'eastmoney.sh.stock\u0000eastmoney.sh.stock\u0000stock\u0000600519\u00001m\u0000orderbook',
    series: { venue: 'eastmoney.sh.stock', family: 'stock', symbol: '600519', timeframe: '1m' },
    channel: 'orderbook',
    session: 'regular',
    workspace: '/ws',
  } as StreamSpec;
}

function init(s: StreamSpec): ConnectionInit {
  return {
    connKey: 'eastmoney.sh.stock#orderbook#600519',
    venue: 'eastmoney.sh.stock',
    specs: [s],
    port: { fetchJson: vi.fn() } as unknown as ConnectionInit['port'],
    signal: new AbortController().signal,
  };
}

const snapshot: DepthSnapshot = { bids: [{ price: 1, volume: 2 }], asks: [{ price: 3, volume: 4 }], asOf: 1 };

describe('eastmoney orderbook stream', () => {
  test('caps 只声明 orderbook，connKey 按 symbol 分开', () => {
    const facet = createEastmoneyOrderBookStream({ provider: { accepts: () => true, depth: async () => ({ ok: true, data: snapshot, asOf: 1 }) } });
    expect(facet.caps.channels).toEqual(['orderbook']);
    expect(facet.caps.connKey(spec())).toBe('eastmoney.sh.stock#orderbook#600519');
  });

  test('第一次 depth 成功即给一帧', async () => {
    const facet = createEastmoneyOrderBookStream({
      provider: { accepts: () => true, depth: vi.fn(async (): Promise<DetailResult<DepthSnapshot>> => ({ ok: true, data: snapshot, asOf: 1 })) },
    });
    const driver = await facet.connect(init(spec()));
    await driver.ready;
    const iterator = driver.frames[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toMatchObject({ kind: 'frame', payload: snapshot });
    await driver.close();
  });

  test('不接受该标的时 connect 以 not-covered 失败', async () => {
    const facet = createEastmoneyOrderBookStream({ provider: { accepts: () => false, depth: async () => ({ ok: true, data: snapshot, asOf: 1 }) } });
    await expect(facet.connect(init(spec()))).rejects.toMatchObject({ code: 'not-covered' });
  });
});
