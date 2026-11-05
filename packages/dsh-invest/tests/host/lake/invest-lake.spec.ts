import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LakeRouteDeps } from '../../../src/host/lake/routes.ts';
import type { LakeCache, SeriesKey } from '../../../src/host/lake/types.ts';
import { createLakeReader } from '../../../src/host/lake/venues/reader.ts';
import { createVenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import { createLakeService, type LakeReader } from '../../../src/host/lake/venues/service.ts';
import { cleanupTempLakes, fakeBars, fundingKey, tempLake } from './helpers.ts';

afterEach(cleanupTempLakes);

const key: SeriesKey = {
  venue: 'binance',
  marketType: 'usdm',
  symbol: 'BTCUSDT',
  kind: 'trade',
  tf: '5m',
};

/** 读面替身：每个方法都是 vi.fn，返回空/undefined；service 只该委托、不该自己读盘。 */
function fakeReader(): LakeReader {
  return {
    root: '/tmp/lake',
    listSeries: vi.fn(async () => []),
    readSeries: vi.fn(async () => []),
    readFunding: vi.fn(async () => []),
    readInstrument: vi.fn(async () => undefined),
    coverage: vi.fn(async () => undefined),
    fundingCoverage: vi.fn(async () => undefined),
    ensure: vi.fn(async () => ({ complete: true, missing: [] })),
    ensureFunding: vi.fn(async () => ({ complete: true, missing: [] })),
    record: vi.fn(async () => undefined),
    instruments: async () => undefined,
  };
}

describe('investLake 服务', () => {
  it('一个服务同时做驱动注册与读取', async () => {
    const registry = createVenueRegistry();
    const reader = fakeReader();
    const service = createLakeService(registry, () => undefined, () => reader, () => 1);
    const bars = fakeBars('binance', ['usdm']);
    const dispose = service.registerVenue(() => ({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars }));

    expect(service.listVenues()).toHaveLength(1);
    await service.readSeries(key, { last: 1 });
    expect(reader.readSeries).toHaveBeenCalledWith(key, { last: 1 });

    dispose();
    expect(service.listVenues()).toEqual([]);
  });

  it('湖运行时未就绪时抛 lake-unavailable，而不是返回空数据', async () => {
    const service = createLakeService(createVenueRegistry(), () => undefined, () => undefined, () => 1);
    await expect(service.readSeries(key, { last: 1 })).rejects.toThrow('lake-unavailable');
    await expect(service.fundingCoverage({ venue: key.venue, marketType: key.marketType, symbol: key.symbol }))
      .rejects.toThrow('lake-unavailable');
  });

  it('root 也走同一个读取面', () => {
    const reader = fakeReader();
    const service = createLakeService(createVenueRegistry(), () => undefined, () => reader, () => 1);
    expect(service.root).toBe(reader.root);
  });
});

/** 只实现 ensure 会碰到的字段：读面其余方法要么没被调用，要么自己 catch 掉 ENOENT。 */
function fakeDeps(root: string, create: LakeRouteDeps['intents']['create']): LakeRouteDeps {
  return {
    root,
    cache: { readBars: () => [], seriesState: () => undefined } as unknown as LakeCache,
    registry: createVenueRegistry(),
    health: async () => ({
      state: 'idle',
      readOnly: false,
      lastClosedBar: null,
      lagMs: null,
      pendingJobs: 0,
      rateLimitedUntil: null,
      lastError: null,
    }),
    rebuildCache: async () => undefined,
    listSeries: async () => [],
    // Intent 控制面(Task 12);这个替身只关心 ensure 的入队。
    readOnly: () => false,
    writerPid: () => undefined,
    now: () => 0,
    market: () => undefined,
    resolveSeries: async () => [],
    seriesForIntent: async () => [],
    intentSymbols: async () => [],
    warn: () => {},
    intents: {
      read: async () => ({ version: 1, revision: 0, intents: [] }),
      create,
      remove: async () => ({ removed: false, revision: 0 }),
    },
    suppressions: {
      read: async () => ({ version: 1, items: [] }),
      set: async () => ({ version: 1, items: [] }),
      removeIntent: async () => ({ version: 1, items: [] }),
    },
    completions: {
      read: async () => ({ version: 1, items: {} }),
      remove: async () => ({ version: 1, items: {} }),
    },
    attempts: {
      read: async () => [],
      retry: async () => undefined,
    },
    scheduler: { tick: async () => undefined },
  };
}

describe('createLakeReader', () => {
  it('deps 未就绪时抛 lake-unavailable；就绪后把读取交给运行时', async () => {
    expect(() => createLakeReader(() => undefined).root).toThrow('lake-unavailable');
    await expect(createLakeReader(() => undefined).readFunding(fundingKey, { from: 0, to: 1 }))
      .rejects.toThrow('lake-unavailable');

    const root = await tempLake();
    const create = vi.fn(async () => ({ intent: { id: 'in_test' }, revision: 1 }));
    const reader = createLakeReader(() => fakeDeps(root, create));

    expect(reader.root).toBe(root);
    expect(await reader.readSeries(key, { last: 1 })).toEqual([]);
    expect(await reader.readFunding(fundingKey, { from: 0, to: 1 })).toEqual([]);
    expect(await reader.coverage(key)).toBeUndefined();

    const result = await reader.ensure(key, { from: 0, to: 60_000 }, { backfill: true });
    expect(result).toEqual({ complete: false, missing: [{ from: 0, to: 60_000 }], jobId: 'in_test' });
    expect(create).toHaveBeenCalledWith({
      requestId: 'lake-reader:binance:usdm:BTCUSDT:trade:5m',
      venue: 'binance',
      marketType: 'usdm',
      target: { kind: 'range', from: 0, to: 60_000 },
      selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true, resolvedAt: 0 },
      kinds: ['trade'],
      tfs: ['5m'],
    }, 0);
  });

  it('同一序列只留一条 reader Intent：窗口变大时换掉旧的，不随每次读长一条', async () => {
    const root = await tempLake();
    const existing = {
      id: 'in_old',
      requestId: 'lake-reader:binance:usdm:BTCUSDT:trade:5m',
      venue: 'binance',
      marketType: 'usdm',
      target: { kind: 'range' as const, from: 0, to: 30_000 },
      selector: { kind: 'list' as const, symbols: ['BTCUSDT'], frozen: true },
      kinds: ['trade' as const],
      tfs: ['5m' as const],
      createdAt: 0,
    };
    const create = vi.fn(async () => ({ intent: { id: 'in_new' }, revision: 2 }));
    const remove = vi.fn(async () => ({ removed: true, revision: 2 }));
    const deps = {
      ...fakeDeps(root, create),
      intents: {
        read: async () => ({ version: 1 as const, revision: 1, intents: [existing] }),
        create,
        remove,
      },
    };
    const reader = createLakeReader(() => deps);
    expect(await reader.ensure(key, { from: 0, to: 60_000 }, { backfill: true })).toMatchObject({ jobId: 'in_new' });
    expect(remove).toHaveBeenCalledWith('in_old');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      requestId: 'lake-reader:binance:usdm:BTCUSDT:trade:5m',
      target: { kind: 'range', from: 0, to: 60_000 },
    }), 0);
  });

  it('不要求 backfill 时只报缺段，不建 Intent', async () => {
    const root = await tempLake();
    const create = vi.fn(async () => ({ intent: { id: 'in_test' }, revision: 1 }));
    const reader = createLakeReader(() => fakeDeps(root, create));

    expect(await reader.ensure(key, { from: 0, to: 60_000 })).toEqual({
      complete: false,
      missing: [{ from: 0, to: 60_000 }],
    });
    expect(create).not.toHaveBeenCalled();
  });
});
