import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTencentOrderBookStream } from '../src/host/orderbook-stream.ts';
import type { ConnectionInit, DetailResult, DepthSnapshot, StreamSpec, StreamTicker } from 'dsh-invest';

function spec(channel: 'ticker' | 'orderbook'): StreamSpec {
  return {
    key: `tencent\u0000tencent\u0000stock\u0000600519\u00001m\u0000${channel}`,
    series: { venue: 'tencent', family: 'stock', symbol: '600519', timeframe: '1m' },
    channel,
    session: 'regular',
    workspace: '/ws',
  } as StreamSpec;
}

function init(specs: readonly StreamSpec[]): ConnectionInit {
  return {
    connKey: `tencent#${specs[0]!.channel}#600519`,
    venue: 'tencent',
    specs,
    port: { fetchJson: vi.fn() } as unknown as ConnectionInit['port'],
    signal: new AbortController().signal,
  };
}

const snapshot: DepthSnapshot = {
  last: 1469,
  prevClose: 1474.84,
  open: 1470,
  high: 1473,
  low: 1456,
  changePct: -0.4,
  bids: [{ price: 1468.99, volume: 200 }],
  asks: [{ price: 1469.01, volume: 300 }],
  asOf: 1,
};

const quote: StreamTicker = {
  last: 1469,
  bid: 1468.99,
  ask: 1469.01,
  open: 1470,
  high: 1473,
  low: 1456,
  prevClose: 1474.84,
  changePct: -0.4,
  baseVolume: 3_240_800,
  quoteVolume: 4_747_727_455,
  // 用真实时刻：轮询按「报价时间落后 5 分钟」降频，写死一个小数字会被当成停牌。
  timestamp: Date.now(),
};

const book = (): Promise<DetailResult<DepthSnapshot>> => Promise.resolve({ ok: true, data: snapshot, asOf: 1 });

function provider(overrides: Partial<{ depth: () => Promise<DetailResult<DepthSnapshot>>; ticker: () => Promise<DetailResult<StreamTicker>> }> = {}) {
  return {
    accepts: () => true,
    depth: overrides.depth ?? book,
    ticker: overrides.ticker ?? (() => Promise.resolve<DetailResult<StreamTicker>>({ ok: true, data: quote, asOf: 1 })),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('tencent 行情 stream', () => {
  test('ticker 与 orderbook 各一条连接：caps 同时声明，connKey 含通道', () => {
    const facet = createTencentOrderBookStream({ provider: provider() });
    expect(facet.caps.channels).toEqual(['ticker', 'orderbook']);
    expect(facet.caps.connKey(spec('ticker'))).toBe('tencent#ticker#600519');
    expect(facet.caps.connKey(spec('orderbook'))).toBe('tencent#orderbook#600519');
  });

  test('ticker 连接只读报价，orderbook 连接只读五档', async () => {
    const depth = vi.fn(book);
    const ticker = vi.fn(provider().ticker);
    const facet = createTencentOrderBookStream({ provider: { accepts: () => true, depth, ticker } });

    const tickerDriver = await facet.connect(init([spec('ticker')]));
    const tickerFrame = await tickerDriver.frames[Symbol.asyncIterator]().next();
    expect(tickerFrame.value).toMatchObject({ kind: 'frame', key: spec('ticker').key, payload: quote });
    expect(ticker).toHaveBeenCalledTimes(1);
    expect(depth).not.toHaveBeenCalled();
    await tickerDriver.close();

    const bookDriver = await facet.connect(init([spec('orderbook')]));
    const bookFrame = await bookDriver.frames[Symbol.asyncIterator]().next();
    expect(bookFrame.value).toMatchObject({ kind: 'frame', key: spec('orderbook').key, payload: snapshot });
    expect(depth).toHaveBeenCalledTimes(1);
    await bookDriver.close();
  });

  test('ticker 5s、盘口 3s', async () => {
    vi.useFakeTimers();
    const ticker = vi.fn(provider().ticker);
    const tickerFacet = createTencentOrderBookStream({ provider: { accepts: () => true, depth: book, ticker } });
    const tickerDriver = await tickerFacet.connect(init([spec('ticker')]));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(ticker).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ticker).toHaveBeenCalledTimes(2);
    await tickerDriver.close();

    const depth = vi.fn(book);
    const bookFacet = createTencentOrderBookStream({ provider: { accepts: () => true, depth, ticker } });
    const bookDriver = await bookFacet.connect(init([spec('orderbook')]));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(depth).toHaveBeenCalledTimes(2);
    await bookDriver.close();
  });

  test('盘口说休市时降到 60s，开盘后恢复', async () => {
    vi.useFakeTimers();
    let closed = true;
    const depth = vi.fn(async (): Promise<DetailResult<DepthSnapshot>> => ({
      ok: true,
      data: closed ? { ...snapshot, marketClosed: true } : snapshot,
      asOf: 1,
    }));
    const facet = createTencentOrderBookStream({ provider: { accepts: () => true, depth, ticker: provider().ticker } });
    const driver = await facet.connect(init([spec('orderbook')]));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(depth).toHaveBeenCalledTimes(1);

    closed = false;
    await vi.advanceTimersByTimeAsync(57_000);
    expect(depth).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(depth).toHaveBeenCalledTimes(3);
    await driver.close();
  });

  test('ticker 的报价时间不再前进时也降到 60s', async () => {
    vi.useFakeTimers();
    let stale = false;
    const ticker = vi.fn(async (): Promise<DetailResult<StreamTicker>> => ({
      ok: true,
      data: { ...quote, timestamp: stale ? Date.now() - 600_000 : Date.now() },
      asOf: 1,
    }));
    const facet = createTencentOrderBookStream({ provider: { accepts: () => true, depth: book, ticker } });
    const driver = await facet.connect(init([spec('ticker')]));
    stale = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ticker).toHaveBeenCalledTimes(2);

    // 第二枪的报价时间停在 10 分钟前，节奏降到 60s。
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ticker).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(55_000);
    expect(ticker).toHaveBeenCalledTimes(3);
    await driver.close();
  });

  test('增量 subscribe 会补出该通道的帧，unsubscribe 后退订', async () => {
    const facet = createTencentOrderBookStream({ provider: provider() });
    const driver = await facet.connect(init([spec('ticker')]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toMatchObject({ key: spec('ticker').key });

    driver.subscribe?.(spec('orderbook'));
    let bookFrame: unknown;
    for (let guard = 0; guard < 4 && bookFrame === undefined; guard += 1) {
      const frame = (await iterator.next()).value as { key?: string } | undefined;
      if (frame?.key === spec('orderbook').key) bookFrame = frame;
    }
    expect(bookFrame).toMatchObject({ kind: 'frame', key: spec('orderbook').key, payload: snapshot });

    driver.unsubscribe?.(spec('orderbook'));
    driver.unsubscribe?.(spec('ticker'));
    await driver.close();
  });

  test('不接受该标的时 connect 以 not-covered 失败', async () => {
    const facet = createTencentOrderBookStream({ provider: { ...provider(), accepts: () => false } });
    await expect(facet.connect(init([spec('ticker')]))).rejects.toMatchObject({ code: 'not-covered' });
  });
});
