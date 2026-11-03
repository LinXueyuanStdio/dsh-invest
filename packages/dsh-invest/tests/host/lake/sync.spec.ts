import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSyncer } from '../../../src/host/lake/sync.ts';
import { createVenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import type { BarSource, VenueDriver } from '../../../src/host/lake/venues/types.ts';

import { bar, type LakeCache } from '../../../src/host/lake/types.ts';

const T0 = Date.UTC(2026, 9, 26, 0, 0, 0);
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

function fakeCache(): LakeCache {
  return { seriesState: vi.fn(() => undefined) } as unknown as LakeCache;
}

function driver(overrides: Partial<BarSource> = {}): VenueDriver {
  const bars: BarSource = {
    id: 'binance',
    marketTypes: ['usdm'],
    kinds: ['trade'],
    limits: { weightPerMinute: 2400, cost: () => 1 },
    listInstruments: vi.fn(async () => []),
    fetchBars: vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] })),
    classifyError: () => ({ kind: 'fatal' }),
    ...overrides,
  };
  return { id: bars.id, marketTypes: bars.marketTypes, kinds: bars.kinds, bars };
}

/**
 * 同步用例的订阅。
 *
 * 缺省订阅现在是**空**(读即订阅,见 `auto-subscribe.ts`),而这些用例测的是
 * 「拿到一条全市场订阅之后同步器怎么跑」—— 所以订阅得显式写进去。
 */
const SYNC_SCOPE = {
  version: 1 as const,
  revision: 1,
  subscriptions: [{ venue: 'binance', marketType: 'usdm', symbols: '*' as const, kinds: ['trade' as const], tf: ['5m' as const], since: '-90d' }],
};

async function setup(scope: unknown = SYNC_SCOPE): Promise<void> {
  root = await mkdtemp(join(tmpdir(), 'lake-sync-'));
  await mkdir(join(root, '_meta'), { recursive: true });
  await writeFile(join(root, '_meta', 'subscriptions.json'), JSON.stringify(scope));
}

describe('lake sync', () => {
  it('未知 venue 只 warn，不请求', async () => {
    await setup();
    const warn = vi.fn();
    const registry = createVenueRegistry();
    const record = vi.fn(async () => ({ accepted: 0 }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn, now: () => T0, record });
    await syncer.tick();
    expect(warn).toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('429 后只请求一次并记 rateLimitedUntil', async () => {
    await setup();
    const fetchBars = vi.fn(async () => { throw Object.assign(new Error('429'), { status: 429 }); });
    const registry = createVenueRegistry();
    registry.register(driver({
      fetchBars,
      listInstruments: async () => [{ schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }] }],
      classifyError: () => ({ kind: 'rate-limit', retryAfterMs: 60_000 }),
    }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 1 })) });
    await syncer.tick();
    await syncer.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(syncer.status().rateLimitedUntil).toBeGreaterThan(T0);
  });

  it('成功一页后记录并进入 live', async () => {
    await setup();
    const registry = createVenueRegistry();
    registry.register(driver({
      listInstruments: async () => [{ schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }] }],
    }));
    const record = vi.fn(async () => ({ accepted: 1 }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0 + 3_600_000, record });
    await syncer.tick();
    expect(record).toHaveBeenCalled();
    expect(syncer.status().state).toBe('live');
  });

  it('一个驱动服务多类市场时,名录按 marketType 过滤', async () => {
    await setup({
      version: 1,
      revision: 1,
      subscriptions: [
        { venue: 'gate', marketType: 'spot', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
        { venue: 'gate', marketType: 'perp', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
      ],
    });
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const registry = createVenueRegistry();
    registry.register(driver({
      id: 'gate',
      marketTypes: ['spot', 'perp'],
      fetchBars,
      listInstruments: async () => [
        { schemaVersion: 1, instrumentId: 'gate:spot:BTCUSDT', venue: 'gate', marketType: 'spot', symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }] },
        { schemaVersion: 1, instrumentId: 'gate:perp:ETHUSDT', venue: 'gate', marketType: 'perp', symbol: 'ETHUSDT', status: 'TRADING', listings: [{ validFrom: 1 }] },
      ],
    }));
    const syncer = createSyncer({
      root, cache: fakeCache(), registry, warn: () => {},
      now: () => T0 + 3_600_000, record: vi.fn(async () => ({ accepted: 1 })),
    });
    await syncer.tick();
    const calls = (fetchBars.mock.calls as unknown as Array<[ { marketType: string; symbol: string } ]>)
      .map(([request]) => [request.marketType, request.symbol]);
    expect(calls).toContainEqual(['spot', 'BTCUSDT']);
    expect(calls).toContainEqual(['perp', 'ETHUSDT']);
    expect(calls).not.toContainEqual(['spot', 'ETHUSDT']);
    expect(calls).not.toContainEqual(['perp', 'BTCUSDT']);
  });

  it('两个 id 相同的驱动各管一类市场：名录互不串，两类市场都排到 series', async () => {
    await setup({
      version: 1,
      revision: 1,
      subscriptions: [
        { venue: 'binance', marketType: 'usdm', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
        { venue: 'binance', marketType: 'spot', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
      ],
    });
    const usdmFetch = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const spotFetch = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const registry = createVenueRegistry();
    registry.register(driver({
      id: 'binance',
      marketTypes: ['usdm'],
      fetchBars: usdmFetch,
      listInstruments: async () => [{
        schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm',
        symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }],
      }],
    }));
    registry.register(driver({
      id: 'binance',
      marketTypes: ['spot'],
      fetchBars: spotFetch,
      listInstruments: async () => [{
        schemaVersion: 1, instrumentId: 'binance:spot:ETHUSDT', venue: 'binance', marketType: 'spot',
        symbol: 'ETHUSDT', status: 'TRADING', listings: [{ validFrom: 1 }],
      }],
    }));
    const syncer = createSyncer({
      root, cache: fakeCache(), registry, warn: () => {},
      now: () => T0 + 3_600_000, record: vi.fn(async () => ({ accepted: 1 })),
    });
    await syncer.tick();

    const requests = (fetch: typeof usdmFetch) => (fetch.mock.calls as unknown as Array<[ { marketType: string; symbol: string } ]>)
      .map(([request]) => `${request.marketType}:${request.symbol}`);
    expect(requests(usdmFetch)).toEqual(['usdm:BTCUSDT']);
    expect(requests(spotFetch)).toEqual(['spot:ETHUSDT']);

    const { readIndex } = await import('../../../src/host/lake/instrument.ts');
    const index = await readIndex(root);
    expect(index?.instruments.map((file) => file.instrumentId).sort())
      .toEqual(['binance:spot:ETHUSDT', 'binance:usdm:BTCUSDT']);
  });

  it('限额桶按 venue:marketType 分开，一类市场吃不到另一类的令牌', async () => {
    await setup({
      version: 1,
      revision: 1,
      subscriptions: [
        { venue: 'binance', marketType: 'usdm', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
        { venue: 'binance', marketType: 'spot', symbols: '*', kinds: ['trade'], tf: ['1h'], since: '-1d' },
      ],
    });
    const usdmFetch = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const spotFetch = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const registry = createVenueRegistry();
    registry.register(driver({
      id: 'binance', marketTypes: ['usdm'], fetchBars: usdmFetch,
      limits: { weightPerMinute: 1, cost: () => 1 },
      listInstruments: async () => [{
        schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm',
        symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }],
      }],
    }));
    registry.register(driver({
      id: 'binance', marketTypes: ['spot'], fetchBars: spotFetch,
      limits: { weightPerMinute: 1, cost: () => 1 },
      listInstruments: async () => [{
        schemaVersion: 1, instrumentId: 'binance:spot:ETHUSDT', venue: 'binance', marketType: 'spot',
        symbol: 'ETHUSDT', status: 'TRADING', listings: [{ validFrom: 1 }],
      }],
    }));
    const syncer = createSyncer({
      root, cache: fakeCache(), registry, warn: () => {},
      now: () => T0 + 3_600_000, record: vi.fn(async () => ({ accepted: 1 })),
    });
    await syncer.tick();

    expect(usdmFetch).toHaveBeenCalledTimes(1);
    expect(spotFetch).toHaveBeenCalledTimes(1);
  });

  it('回填队列可入队与取消', async () => {
    await setup();
    const registry = createVenueRegistry();
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    const id = syncer.enqueue({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: T0 - 1000, to: T0 });
    expect(id).toBeGreaterThan(0);
    expect(syncer.cancel(id)).toBe(true);
    expect(syncer.cancel(id)).toBe(false);
  });
});

describe('lake sync pause and queue', () => {
  it('按 venue 暂停真的停', async () => {
    await setup();
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    const registry = createVenueRegistry();
    registry.register(driver({
      fetchBars,
      listInstruments: async () => [{ schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }] }],
    }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0 + 3_600_000, record: vi.fn(async () => ({ accepted: 1 })) });
    await syncer.tick();
    const before = fetchBars.mock.calls.length;
    syncer.pause('binance');
    expect(syncer.status('binance', 'usdm').state).toBe('paused');
    await syncer.tick();
    expect(fetchBars.mock.calls.length).toBe(before);
  });

  it('队列展开所有 seriesId，429 时留在队里', async () => {
    await setup();
    const registry = createVenueRegistry();
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    registry.register(driver({ fetchBars }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    syncer.enqueue({
      seriesIds: ['binance:usdm:BTCUSDT:trade:5m', 'binance:usdm:ETHUSDT:trade:5m', 'binance:usdm:SOLUSDT:trade:5m'],
      from: T0,
      to: T0 + 3_600_000,
    });
    await syncer.tick();
    expect(fetchBars).toHaveBeenCalledTimes(3);
    expect(syncer.status().pendingJobs).toBe(0);

    const failing = createVenueRegistry();
    failing.register(driver({ fetchBars: vi.fn(async () => { throw Object.assign(new Error('429'), { status: 429 }); }), classifyError: () => ({ kind: 'rate-limit', retryAfterMs: 60_000 }) }));
    const blocked = createSyncer({ root, cache: fakeCache(), registry: failing, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    const id = blocked.enqueue({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: T0, to: T0 + 3_600_000 });
    await blocked.tick();
    expect(blocked.status().pendingJobs).toBeGreaterThanOrEqual(1);
    expect(blocked.cancel(id)).toBe(true);
  });
});

describe('lake sync backfill queue hardening', () => {
  it('暂停时队列不再请求，恢复后继续', async () => {
    await setup();
    const registry = createVenueRegistry();
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    registry.register(driver({ fetchBars }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    syncer.pause('binance');
    syncer.enqueue({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: T0, to: T0 + 3_600_000 });
    await syncer.tick();
    expect(fetchBars).not.toHaveBeenCalled();
    syncer.resume('binance');
    await syncer.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
  });

  it('队列持久化：新实例读到未完成的项', async () => {
    await setup();
    const registry = createVenueRegistry();
    const first = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    first.enqueue({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: T0, to: T0 + 3_600_000 });
    await new Promise((resolveWait) => { setTimeout(resolveWait, 20); });

    const secondRegistry = createVenueRegistry();
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    secondRegistry.register(driver({ fetchBars }));
    const second = createSyncer({ root, cache: fakeCache(), registry: secondRegistry, warn: () => {}, now: () => T0, record: vi.fn(async () => ({ accepted: 0 })) });
    await second.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(second.status().pendingJobs).toBe(0);
  });

  it('ENOSPC 时暂停本轮，不在同一轮继续打', async () => {
    await setup();
    const registry = createVenueRegistry();
    const fetchBars = vi.fn(async () => ({ records: [bar(T0, 1, 1, 1, 1)] }));
    registry.register(driver({ fetchBars }));
    const record = vi.fn(async () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); });
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0, record, perTick: 3 });
    syncer.enqueue({
      seriesIds: ['binance:usdm:BTCUSDT:trade:5m', 'binance:usdm:ETHUSDT:trade:5m', 'binance:usdm:SOLUSDT:trade:5m'],
      from: T0, to: T0 + 3_600_000,
    });
    await syncer.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(syncer.status().lastError ?? '').toMatch(/no space|ENOSPC|磁盘/);
  });

  it('限流到期后清掉 rateLimitedUntil', async () => {
    await setup();
    const registry = createVenueRegistry();
    registry.register(driver({ fetchBars: vi.fn(async () => { throw Object.assign(new Error('429'), { status: 429 }); }), classifyError: () => ({ kind: 'rate-limit', retryAfterMs: 1_000 }) }));
    let at = T0;
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => at, record: vi.fn(async () => ({ accepted: 0 })) });
    syncer.enqueue({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: T0, to: T0 + 3_600_000 });
    await syncer.tick();
    expect(syncer.status().rateLimitedUntil).toBeGreaterThan(T0);
    at = T0 + 5_000;
    await syncer.tick();
    const until = syncer.status().rateLimitedUntil;
    expect(until === undefined || until > at).toBe(true);
  });
});

describe('lake sync metadata', () => {
  it('同步时落 instrument.json 与名录索引', async () => {
    await setup();
    const registry = createVenueRegistry();
    registry.register(driver({
      listInstruments: async () => [{
        schemaVersion: 1, instrumentId: 'binance:usdm:BTCUSDT', venue: 'binance', marketType: 'usdm',
        symbol: 'BTCUSDT', status: 'TRADING', listings: [{ validFrom: 1 }],
      }],
    }));
    const syncer = createSyncer({ root, cache: fakeCache(), registry, warn: () => {}, now: () => T0 + 3_600_000, record: vi.fn(async () => ({ accepted: 1 })) });
    await syncer.tick();

    const { readInstrument, readIndex } = await import('../../../src/host/lake/instrument.ts');
    const key = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade' as const, tf: '5m' as const };
    expect((await readInstrument(root, key))?.symbol).toBe('BTCUSDT');
    expect((await readIndex(root))?.instruments).toHaveLength(1);
  });
});
