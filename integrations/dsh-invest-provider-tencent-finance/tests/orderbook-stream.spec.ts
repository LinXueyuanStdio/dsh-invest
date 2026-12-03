import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTencentOrderBookStream } from '../src/host/orderbook-stream.ts';
import type { ConnectionInit, DetailPorts, DetailResult, DepthSnapshot, StreamSpec, StreamTicker, StreamTrade } from 'dsh-invest';
import type { TencentTick, TencentTickReader } from '../src/host/ticks.ts';

function spec(channel: 'ticker' | 'orderbook' | 'trades'): StreamSpec {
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
    expect(facet.caps.channels).toEqual(['bars', 'ticker', 'orderbook', 'trades']);
    expect(facet.caps.connKey(spec('ticker'))).toBe('tencent#ticker#600519');
    expect(facet.caps.connKey(spec('orderbook'))).toBe('tencent#orderbook#600519');
    expect(facet.caps.connKey(spec('trades'))).toBe('tencent#trades#600519');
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

/** 固定交易日的报价：逐笔的日期来自快照，不能来自本地时钟。 */
const TRADE_DAY = '2026-11-26';
const tradeQuote: StreamTicker = {
  last: 1469,
  timestamp: Date.parse(`${TRADE_DAY}T15:00:00+08:00`),
};

function tick(seq: number, clock: string, volume = 3): TencentTick {
  return { seq, clock, price: 1465.1, volume, amount: volume * 100 * 1465.1, side: seq % 2 === 0 ? 'buy' : 'sell' };
}

/** 09:30:00 起算的钟点；换日那一页从 09:25:00 起，和真实开盘一致。 */
function clockAt(base: number, offset: number): string {
  const total = base + offset;
  const part = (value: number): string => String(value).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

const DAY1_BASE = 9 * 3600 + 30 * 60;
const DAY2_BASE = 9 * 3600 + 25 * 60;

/** 一页 70 笔，从 `first` 起，钟点从 `base` 起算。 */
function page70(first: number, base = DAY1_BASE): TencentTick[] {
  return Array.from({ length: 70 }, (_, index) => tick(first + index, clockAt(base, index)));
}

/** 用「页号 → 该页」造替身；没有的页就是末页之后。 */
function tickReader(pages: Map<number, readonly TencentTick[]>): TencentTickReader & {
  readonly readPage: ReturnType<typeof vi.fn>;
  readonly findLastPage: ReturnType<typeof vi.fn>;
} {
  return {
    readPage: vi.fn(async (_ports: DetailPorts, _symbol: string, page: number) => {
      const ticks = pages.get(page);
      return ticks === undefined ? undefined : { page, ticks };
    }),
    findLastPage: vi.fn(async () => {
      const keys = [...pages.keys()].sort((a, b) => a - b);
      return keys.length === 0 ? undefined : keys[keys.length - 1];
    }),
  };
}

/** 收前 n 条帧。 */
async function drain(iterator: AsyncIterator<unknown>, n: number): Promise<Array<{ key?: string; payload?: StreamTrade }>> {
  const frames: Array<{ key?: string; payload?: StreamTrade }> = [];
  for (let index = 0; index < n; index += 1) {
    const next = await iterator.next();
    if (next.done === true) break;
    frames.push(next.value as { key?: string; payload?: StreamTrade });
  }
  return frames;
}

describe('tencent 逐笔 stream', () => {
  test('冷启动只回填最新 60 笔：日期取自快照，量按手折成股', async () => {
    const pages = new Map([[0, page70(0)], [1, page70(70, DAY1_BASE + 70)]]);
    const facet = createTencentOrderBookStream({
      provider: { accepts: () => true, depth: book, ticker: async () => ({ ok: true, data: tradeQuote, asOf: 1 }) },
      ticks: tickReader(pages),
    });
    const driver = await facet.connect(init([spec('trades')]));
    const frames = await drain(driver.frames[Symbol.asyncIterator](), 60);

    expect(frames).toHaveLength(60);
    // 末页 70 笔，只发最后 60 笔（seq 80..139）。
    expect(frames[0]!.payload).toMatchObject({ id: '80', price: 1465.1, amount: 300, side: 'buy' });
    expect(frames[59]!.payload).toMatchObject({ id: '139' });
    expect(frames[0]!.payload?.timestamp).toBe(Date.parse(`${TRADE_DAY}T09:31:20+08:00`));
    expect(frames[0]!.key).toBe(spec('trades').key);
    await driver.close();
  });

  test('稳态只发序号更新的那些，不重复发整页', async () => {
    vi.useFakeTimers();
    const pages = new Map<number, readonly TencentTick[]>([[0, page70(0)]]);
    const ticks = tickReader(pages);
    const facet = createTencentOrderBookStream({
      provider: { accepts: () => true, depth: book, ticker: async () => ({ ok: true, data: tradeQuote, asOf: 1 }) },
      ticks,
    });
    const driver = await facet.connect(init([spec('trades')]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect(await drain(iterator, 60)).toHaveLength(60);

    // 末页不满 70 时每次只重读一页；多出两笔，就只发两笔。
    pages.set(0, [...page70(0), tick(70, clockAt(DAY1_BASE, 70)), tick(71, clockAt(DAY1_BASE, 71))]);
    await vi.advanceTimersByTimeAsync(3_000);
    const fresh = await drain(iterator, 2);
    expect(fresh.map((one) => one.payload?.id)).toEqual(['70', '71']);
    await driver.close();
  });

  test('当日还没有成交时连接照样成立，不发帧、也不报不覆盖', async () => {
    const facet = createTencentOrderBookStream({
      provider: { accepts: () => true, depth: book, ticker: async () => ({ ok: true, data: tradeQuote, asOf: 1 }) },
      ticks: tickReader(new Map()),
    });
    const driver = await facet.connect(init([spec('trades')]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    const pending = iterator.next();
    const raced = await Promise.race([pending.then(() => 'frame'), Promise.resolve('none')]);
    expect(raced).toBe('none');
    await driver.close();
  });

  test('上游明确说没有这只标的时以 not-covered 失败', async () => {
    const facet = createTencentOrderBookStream({
      provider: {
        accepts: () => true,
        depth: book,
        ticker: async () => ({ ok: false, code: 'not-covered', message: '没有' }),
      },
      ticks: tickReader(new Map()),
    });
    await expect(facet.connect(init([spec('trades')]))).rejects.toMatchObject({ code: 'not-covered' });
  });

  test('换日（序号归零）后重新定日，不把新一天的成交标成昨天', async () => {
    vi.useFakeTimers();
    const pages = new Map<number, readonly TencentTick[]>([[0, page70(0)]]);
    let day = TRADE_DAY;
    const ticker = vi.fn(async () => ({
      ok: true as const,
      data: { ...tradeQuote, timestamp: Date.parse(`${day}T15:00:00+08:00`) },
      asOf: 1,
    }));
    const facet = createTencentOrderBookStream({
      provider: { accepts: () => true, depth: book, ticker },
      ticks: tickReader(pages),
    });
    const driver = await facet.connect(init([spec('trades')]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    await drain(iterator, 60);

    // 新的一天：页号与序号都从 0 重来。
    day = '2026-11-27';
    pages.set(0, page70(0, DAY2_BASE));
    await vi.advanceTimersByTimeAsync(3_000);
    // 这一枪发现序号倒退，丢掉并重定日；下一枪才发新一天的成交。
    await vi.advanceTimersByTimeAsync(3_000);
    const frames = await drain(iterator, 60);
    // 新的一天同样只回填最新 60 笔（seq 10..69）。
    expect(frames[0]!.payload?.timestamp).toBe(Date.parse('2026-11-27T09:25:10+08:00'));
    expect(ticker).toHaveBeenCalledTimes(2);
    await driver.close();
  });
});
