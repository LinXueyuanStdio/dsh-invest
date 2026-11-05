/**
 * 共享行情面:读穿行情湖、实时尾巴、单飞与 `ttlMs`。
 *
 * @module tests/host/feed/shared-feed
 */

import { describe, expect, it } from 'vitest';
import { createSharedFeed } from '../../../src/host/feed/shared-feed.ts';
import { lakeStats } from '../../../src/host/feed/lake-stats.ts';
import { FeedError } from '../../../src/host/feed/index.ts';
import type { FeedBar, FeedQuery, HostFeed, Venue } from '../../../src/host/feed/index.ts';

const VENUE: Venue = {
  id: 'binancefutures',
  provider: 'binancefutures',
  timeframes: ['1'],
  maxLimit: 1500,
  notCoveredStatus: [400],
  lake: {
    venue: 'binance',
    marketType: 'usdm',
    ticker: (ticker) => ticker,
    timeframe: (tf) => (tf === '1' ? '1m' : tf === 'D' ? '1d' : undefined),
  },
};

const QUERY: FeedQuery = { venue: 'binancefutures', ticker: 'BTCUSDT', timeframe: '1' };

/** 一个记账用的内层 feed。 */
function fakeInner(rows: readonly FeedBar[] = []) {
  const calls: FeedQuery[] = [];
  const inner = {
    bars: async (query: FeedQuery) => { calls.push(query); return { bars: [...rows], asOf: 1_000 }; },
    symbols: async () => ({ symbols: [], asOf: 0 }),
    symbolInfo: async () => { throw new Error('n/a'); },
    venues: [VENUE],
  } as unknown as HostFeed;
  return { calls, inner };
}

describe('shared feed', () => {
  it('ttl 内同一个窗口只打一次上游', async () => {
    let now = 10_000;
    const { calls, inner } = fakeInner([{ time: 9_940, open: 1, high: 2, low: 1, close: 1.5 }]);
    const feed = createSharedFeed({ inner, lake: () => undefined, now: () => now });
    await feed.bars({ ...QUERY, limit: 2 });
    now = 12_000;
    await feed.bars({ ...QUERY, limit: 2 });
    expect(calls).toHaveLength(1);
    now = 16_000;
    await feed.bars({ ...QUERY, limit: 2 });
    expect(calls).toHaveLength(2);
  });

  it('已收盘的窗口优先读湖,不打上游', async () => {
    const { calls, inner } = fakeInner();
    const recorded: unknown[] = [];
    const lake = {
      ensure: async () => ({ complete: true, missing: [] }),
      readSeries: async () => [{ eventTime: 60_000, open: 1, high: 1, low: 1, close: 1 }],
      coverage: async () => undefined,
      record: async (key: unknown, bars: unknown) => { recorded.push([key, bars]); },
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 200_000 });
    const result = await feed.bars({ ...QUERY, from: 60_000, to: 120_000, limit: 10 });
    expect(result.bars).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  it('形成中的那根不写湖', async () => {
    const { inner } = fakeInner([
      { time: 60_000, open: 1, high: 1, low: 1, close: 1 },
      { time: 120_000, open: 1, high: 1, low: 1, close: 2 },
    ]);
    const recorded: Array<{ eventTime: number }> = [];
    const lake = {
      ensure: async () => ({ complete: false, missing: [] }),
      readSeries: async () => [],
      coverage: async () => undefined,
      record: async (_key: unknown, bars: readonly { eventTime: number }[]) => { recorded.push(...bars); },
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 120_500 });
    await feed.bars({ ...QUERY, limit: 2 });
    expect(recorded.map((bar) => bar.eventTime)).toEqual([60_000]);
  });

  it('实时尾巴在,就不为那一根打上游', async () => {
    let now = 100_000;
    const { calls, inner } = fakeInner();
    const feed = createSharedFeed({
      inner,
      lake: () => undefined,
      now: () => now,
      live: () => ({
        last: () => ({ bar: { time: 99_960, open: 1, high: 2, low: 1, close: 1.25 }, closed: false, transport: 'websocket' }),
        subscribe: () => ({ stop: () => {}, transport: () => 'websocket' }),
        stats: () => ({ keys: 1, listeners: 1 }),
        stop: () => {},
      }),
    });
    const result = await feed.bars({ ...QUERY, limit: 2 });
    expect(result.bars.at(-1)?.close).toBe(1.25);
    expect(calls).toHaveLength(0);
  });

  it('上游失败时,下一次读在负缓存里不再拨号', async () => {
    let now = 10_000;
    let calls = 0;
    const inner = {
      bars: async () => { calls += 1; throw new FeedError('upstream-error', 'ETIMEDOUT'); },
      symbols: async () => ({ symbols: [], asOf: 0 }),
      venues: [VENUE],
    } as unknown as HostFeed;
    const feed = createSharedFeed({ inner, lake: () => undefined, now: () => now, negativeTtlMs: 5_000 });
    await expect(feed.bars({ ...QUERY, limit: 2 })).rejects.toThrow(/ETIMEDOUT/);
    await expect(feed.bars({ ...QUERY, limit: 2 })).rejects.toThrow();
    expect(calls).toBe(1);
    now += 6_000;
    await expect(feed.bars({ ...QUERY, limit: 2 })).rejects.toThrow(/ETIMEDOUT/);
    expect(calls).toBe(2);
  });
});

describe('湖里的数据不完整时', () => {
  it('只用盘上那几根,缺的那段单独补(而不是整段重下)', async () => {
    // 内层(网络)与湖(盘上)的 bar 形状不同:一个 `time`,一个 `eventTime`。
    const rows = Array.from({ length: 10 }, (_, index) => ({
      time: 60_000 + index * 60_000,
      open: 1, high: 1, low: 1, close: 1,
    }));
    const { calls, inner } = fakeInner(rows);
    const lakeRows = Array.from({ length: 2 }, (_, index) => ({
      eventTime: 60_000 + index * 60_000,
      open: 1, high: 1, low: 1, close: 1,
    }));
    const written: number[] = [];
    const lake = {
      ensure: async () => ({ complete: false, missing: [] }),
      // 湖里只有最早两根:缺的是后面 8 根。
      readSeries: async () => lakeRows,
      coverage: async () => undefined,
      record: async (_key: unknown, bars: readonly { eventTime: number }[]) => { written.push(...bars.map((bar) => bar.eventTime)); },
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 700_000 });
    const result = await feed.bars({ ...QUERY, from: 60_000, to: 660_000, limit: 10 });
    expect(result.bars.map((bar) => bar.time)).toEqual(rows.map((bar) => bar.time));
    // 只补一次,而且只补缺口那一窗(从第三根开始),不是整段。
    expect(calls).toHaveLength(1);
    expect(calls[0]?.from).toBe(180_000);
    expect(written).toHaveLength(10);
  });

  it('盘上够、只差形成中的那一根时打一次上游补尾巴', async () => {
    const lakeRows = Array.from({ length: 3 }, (_, index) => ({
      eventTime: 60_000 + index * 60_000,
      open: 1, high: 1, low: 1, close: 1,
    }));
    const tail = { time: 240_000, open: 1, high: 1, low: 1, close: 2 };
    const { calls, inner } = fakeInner([tail]);
    const lake = {
      ensure: async () => ({ complete: true, missing: [] }),
      readSeries: async () => lakeRows,
      coverage: async () => undefined,
      record: async () => undefined,
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 300_000 });
    const result = await feed.bars({ ...QUERY, from: 60_000, to: 300_000, limit: 5 });
    expect(result.bars.map((bar) => bar.time)).toEqual([60_000, 120_000, 180_000, 240_000]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.from).toBe(240_000);
  });
});

describe('窗口落在未来时(自选日线的 today+DAY)', () => {
  it('湖仍然可用,并且把实时那一根并进来', async () => {
    // 湖里存的是 LakeBar(`eventTime`),不是 FeedBar(`time`)。
    const rows = Array.from({ length: 3 }, (_, index) => ({
      eventTime: index * 86_400_000,
      open: 1, high: 1, low: 1, close: 1,
    }));
    const { calls, inner } = fakeInner();
    const lake = {
      ensure: async () => ({ complete: true, missing: [] }),
      readSeries: async () => rows,
      coverage: async () => undefined,
      record: async () => undefined,
    };
    const now = 2 * 86_400_000 + 1_000;
    const feed = createSharedFeed({
      inner,
      lake: () => lake as never,
      now: () => now,
      live: () => ({
        last: () => ({ bar: { time: now - 1_000, open: 1, high: 1, low: 1, close: 9 }, closed: false, transport: 'websocket' }),
        subscribe: () => ({ stop: () => {}, transport: () => 'websocket' }),
        stats: () => ({ keys: 1, listeners: 1 }),
        stop: () => {},
      }),
    });
    // to 在未来(今天 + 一天):湖里只有已收盘的日线,实时那根来自推送。
    const result = await feed.bars({ ...QUERY, timeframe: 'D', from: 0, to: now + 86_400_000, limit: 10 });
    expect(calls).toHaveLength(0);
    expect(result.bars.at(-1)?.close).toBe(9);
  });
});

describe('负缓存的错误语义', () => {
  it('not-covered 不进负缓存,而且原样抛出 FeedError(不是裸 Error)', async () => {
    let calls = 0;
    const inner = {
      bars: async () => { calls += 1; throw new FeedError('not-covered', '没有这个标的'); },
      symbols: async () => ({ symbols: [], asOf: 0 }),
      venues: [VENUE],
    } as unknown as HostFeed;
    const feed = createSharedFeed({ inner, lake: () => undefined, now: () => 10_000 });
    await expect(feed.bars({ ...QUERY, limit: 2 })).rejects.toBeInstanceOf(FeedError);
    await expect(feed.bars({ ...QUERY, limit: 2 })).rejects.toBeInstanceOf(FeedError);
    // 参数/标的类的错不该被缓存:两次都该打到上游。
    expect(calls).toBe(2);
  });
});

describe('湖命中率', () => {
  it('盘上命中记 lake,缺口补取单独记,全空走上游记 upstream', async () => {
    lakeStats().reset();
    const lakeRows = [{ eventTime: 60_000, open: 1, high: 1, low: 1, close: 1 }];
    const { inner } = fakeInner([{ time: 120_000, open: 1, high: 1, low: 1, close: 2 }]);
    const lake = {
      ensure: async () => ({ complete: true, missing: [] }),
      readSeries: async () => lakeRows,
      coverage: async () => undefined,
      record: async () => undefined,
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 200_000 });
    await feed.bars({ ...QUERY, from: 60_000, to: 180_000, limit: 3 });
    const snapshot = lakeStats().snapshot();
    expect(snapshot.hits.lake).toBe(1);
    expect(snapshot.gapFetches).toBe(1);
    expect(snapshot.gapBars).toBe(1);
  });
});

describe('shared feed 的 venue 元数据透传', () => {
  it('inner 有 calendar 时外层有；没有时外层没有', async () => {
    const { inner } = fakeInner();
    const withCalendar = {
      ...inner,
      calendar: async () => ({ windows: [[1, 2]] as Array<[number, number]> }),
    } as unknown as HostFeed;
    const feed = createSharedFeed({ inner: withCalendar, lake: () => undefined });
    await expect(feed.calendar!('binancefutures', 'BTCUSDT', {
      from: 1, to: 2, session: 'regular',
    })).resolves.toEqual({ windows: [[1, 2]] });

    const none = createSharedFeed({ inner: inner as HostFeed, lake: () => undefined });
    expect(none.calendar).toBeUndefined();
  });
});

describe('session 在共享层', () => {
  it('内存窗口键按 session 分开', async () => {
    const { calls, inner } = fakeInner([{ time: 60_000, open: 1, high: 2, low: 1, close: 1.5 }]);
    const feed = createSharedFeed({ inner, lake: () => undefined, now: () => 100_000 });
    await feed.bars({ ...QUERY, session: 'regular' });
    await feed.bars({ ...QUERY, session: 'extended' });
    expect(calls.map((query) => query.session)).toEqual(['regular', 'extended']);
  });

  it('extended 不读湖、不写湖', async () => {
    const { inner } = fakeInner([{ time: 60_000, open: 1, high: 2, low: 1, close: 1.5 }]);
    const reads: number[] = [];
    const writes: number[] = [];
    const lake = {
      ensure: async () => ({ complete: true, missing: [] }),
      readSeries: async () => { reads.push(1); return []; },
      coverage: async () => undefined,
      record: async () => { writes.push(1); },
      touch: async () => { writes.push(1); },
    };
    const feed = createSharedFeed({ inner, lake: () => lake as never, now: () => 200_000 });
    await feed.bars({ ...QUERY, session: 'extended', from: 60_000, to: 120_000, limit: 10 });
    expect(reads).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });
});
