/**
 * CCXT Pro K 线驱动：首帧、收盘判定、代理配置与退订。
 * 全部用注入的假 ccxt 客户端，不 import 真 ccxt、不碰网络。
 */

import { describe, expect, it, vi } from 'vitest';
import type { ConnectionInit, StreamSpec } from 'dsh-invest';
import { connectCcxtProBars, connectCcxtProTicker, connectCcxtProTrades } from '../src/host/stream-pro.ts';
import type { CcxtExchangeLike } from '../src/host/venue.ts';

const spec: StreamSpec = {
  key: 'k1',
  series: { venue: 'ccxt.okx', family: 'spot', symbol: 'BTC/USDT', timeframe: '1m' },
  channel: 'bars',
};

function init(proxyUrl?: string): ConnectionInit {
  return {
    connKey: 'ccxt.okx#BTC/USDT#1m',
    venue: 'ccxt.okx',
    specs: [spec],
    port: { fetchJson: async () => ({ status: 200, body: {} }) },
    signal: new AbortController().signal,
    ...(proxyUrl === undefined ? {} : { proxyUrl }),
  };
}

const row = (time: number, close: number): unknown[] => [time, 1, 2, 0.5, close, 10];

async function nextFrame(iterator: AsyncIterator<unknown>, timeoutMs = 200): Promise<unknown> {
  const result = await Promise.race([
    iterator.next(),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => { reject(new Error('等待 K 线帧超时')); }, timeoutMs);
    }),
  ]);
  return result.value;
}

describe('connectCcxtProBars', () => {
  it('首帧与后续帧；出现更晚一根时把上一根标成 closed', async () => {
    let resolveSecond: ((rows: readonly unknown[][]) => void) | undefined;
    const unwatch = vi.fn(async () => {});
    let calls = 0;
    const exchange: CcxtExchangeLike = {
      async fetchOHLCV() { return []; },
      has: { watchOHLCV: true },
      watchOHLCV: vi.fn(() => {
        calls += 1;
        if (calls === 1) return Promise.resolve([row(1_700_000_000_000, 100)]);
        return new Promise<readonly unknown[][]>((resolve) => { resolveSecond = resolve; });
      }),
      unwatchOHLCV: unwatch,
    };
    const load = vi.fn(async () => exchange);
    const driver = await connectCcxtProBars((tf) => tf, load)(init());
    const iterator = driver.frames[Symbol.asyncIterator]();

    expect(await nextFrame(iterator)).toMatchObject({
      kind: 'frame', key: 'k1', payload: { time: 1_700_000_000_000, close: 100 },
    });
    await vi.waitFor(() => expect(resolveSecond).toBeDefined());
    resolveSecond!([row(1_700_000_060_000, 101)]);
    // 先补上一根的收盘帧，再给新一根。
    expect(await nextFrame(iterator)).toMatchObject({
      kind: 'frame', key: 'k1', closed: true, payload: { time: 1_700_000_000_000, close: 100 },
    });
    expect(await nextFrame(iterator)).toMatchObject({
      kind: 'frame', key: 'k1', payload: { time: 1_700_000_060_000, close: 101 },
    });

    await driver.close();
    expect(unwatch).toHaveBeenCalledWith('BTC/USDT', '1m');
  });

  it('ticker：把 ccxt 报价折成 StreamTicker', async () => {
    const exchange: CcxtExchangeLike = {
      async fetchOHLCV() { return []; },
      has: { watchTicker: true },
      watchTicker: async () => ({
        last: 100, bid: 99, ask: 101, percentage: 1.5, baseVolume: 10, quoteVolume: 1000, timestamp: 1_700_000_000_000,
      }),
      unwatchTicker: vi.fn(async () => {}),
    };
    const driver = await connectCcxtProTicker(async () => exchange)(init());
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect(await nextFrame(iterator)).toEqual({
      kind: 'frame',
      key: 'k1',
      payload: {
        last: 100, bid: 99, ask: 101, changePct: 1.5, baseVolume: 10, quoteVolume: 1000, timestamp: 1_700_000_000_000,
      },
    });
    await driver.close();
  });

  it('trades：一批多笔逐笔发；重复的 id 不再发', async () => {
    let resolveSecond: ((rows: readonly unknown[]) => void) | undefined;
    let calls = 0;
    const first = [
      { id: 't1', price: 100, amount: 1, side: 'buy', timestamp: 1 },
      { id: 't2', price: 101, amount: 2, side: 'sell', timestamp: 2 },
    ];
    const exchange: CcxtExchangeLike = {
      async fetchOHLCV() { return []; },
      has: { watchTrades: true },
      watchTrades: vi.fn(() => {
        calls += 1;
        if (calls === 1) return Promise.resolve(first);
        return new Promise<readonly unknown[]>((resolve) => { resolveSecond = resolve; });
      }),
    };
    const driver = await connectCcxtProTrades(async () => exchange)(init());
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect(await nextFrame(iterator)).toMatchObject({ kind: 'frame', key: 'k1', payload: { id: 't1', price: 100, amount: 1, side: 'buy' } });
    expect(await nextFrame(iterator)).toMatchObject({ kind: 'frame', key: 'k1', payload: { id: 't2', price: 101, amount: 2, side: 'sell' } });
    await vi.waitFor(() => expect(resolveSecond).toBeDefined());
    resolveSecond!([...first, { id: 't3', price: 102, amount: 3, side: 'buy', timestamp: 3 }]);
    expect(await nextFrame(iterator)).toMatchObject({ kind: 'frame', key: 'k1', payload: { id: 't3', price: 102, amount: 3 } });
    await driver.close();
  });

  it('代理 URL 以 wsProxy 传给 ccxt；没有代理时不传', async () => {
    const exchange: CcxtExchangeLike = {
      async fetchOHLCV() { return []; },
      has: { watchOHLCV: true },
      watchOHLCV: async () => [row(1, 1)],
    };
    const load = vi.fn(async (_exchange: string, _fetch: unknown, _config?: Readonly<Record<string, unknown>>) => exchange);
    const connect = connectCcxtProBars((tf) => tf, load);
    await (await connect(init('http://127.0.0.1:7890'))).close();
    expect(load.mock.calls.at(-1)?.[2]).toEqual({ wsProxy: 'http://127.0.0.1:7890' });

    await (await connect(init())).close();
    expect(load.mock.calls.at(-1)?.[2]).toEqual({});
  });

  it('首帧 watchOHLCV 失败时 connect 直接拒绝，让调用方回退轮询', async () => {
    const exchange: CcxtExchangeLike = {
      async fetchOHLCV() { return []; },
      has: { watchOHLCV: true },
      watchOHLCV: async () => { throw new Error('no websocket'); },
    };
    const driver = await connectCcxtProBars((tf) => tf, async () => exchange)(init());
    await expect(driver.ready).rejects.toThrow('no websocket');
    await driver.close();
  });
});
