import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bar, type DataKind } from '../../../src/host/lake/types.ts';
import { createLakeRuntime } from '../../../src/host/lake/index.ts';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { acquireWriterLock } from '../../../src/host/lake/lock.ts';
import {
  createInstrumentRefresher,
  INSTRUMENT_REFRESHED_AT_KEY,
  INSTRUMENT_REFRESH_MS,
} from '../../../src/host/lake/instruments-refresh.ts';
import type { InstrumentFile } from '../../../src/host/lake/instrument.ts';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import type { LakeCache } from '../../../src/host/lake/types.ts';
import type { VenueRegistry } from '../../../src/host/lake/venues/registry.ts';

const NOW = Date.UTC(2026, 10, 5, 12, 0, 0);
const http: FetchJson = async () => ({ status: 200, body: { symbols: [] } });

let root = '';
const caches = new Map<string, LakeCache>();
afterEach(async () => {
  for (const cache of caches.values()) cache.close();
  caches.clear();
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

/**
 * 名录现在住在 `_cache/lake.sqlite`，断言要一个同根的缓存句柄。
 *
 * 与运行时各开一条连接（WAL 允许），读到的都是已提交的行。
 */
function cacheAt(at: string): LakeCache {
  const existing = caches.get(at);
  if (existing !== undefined) return existing;
  const cache = openLakeCache({
    path: join(at, '_cache', 'lake.sqlite'),
    lakeRoot: at,
    now: () => NOW,
    warn: () => {},
  });
  caches.set(at, cache);
  return cache;
}

async function freshRoot(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-instruments-'));
  return root;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false);
}

/** 等一个条件成立（后台刷新没有可 await 的句柄，测试只能等到落盘为止）。 */
async function waitFor(check: () => Promise<boolean>, budgetMs = 2_000): Promise<void> {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`waitFor 超时（${budgetMs}ms）`);
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** `instrument.json` 的位置：`<root>/<venue>/<marketType>/<symbol>/instrument.json`。 */
function instrumentPath(at: string, venue: string, marketType: string, symbol: string): string {
  return join(at, venue, marketType, symbol, 'instrument.json');
}

function instrument(venue: string, marketType: string, symbol: string): InstrumentFile {
  return {
    schemaVersion: 1,
    instrumentId: `${venue}:${marketType}:${symbol}`,
    venue,
    marketType,
    symbol,
    status: 'TRADING',
    listings: [{ validFrom: 0 }],
  };
}

function driverOf(
  id: string,
  marketType: string,
  files: readonly InstrumentFile[],
  overrides: { listInstruments?: () => Promise<readonly InstrumentFile[]> } = {},
) {
  const driver = {
    id,
    marketTypes: [marketType],
    kinds: ['trade' as DataKind],
    limits: { weightPerMinute: 100, cost: () => 1 },
    listInstruments: overrides.listInstruments ?? (async () => files),
    fetchBars: async () => ({ records: [bar(NOW - 86_400_000, 1, 1, 1, 1)] }),
    classifyError: () => ({ kind: 'fatal' as const }),
  };
  return { id: driver.id, marketTypes: driver.marketTypes, kinds: driver.kinds, bars: driver };
}

function registryOf(bars: readonly unknown[]): VenueRegistry {
  return { list: () => bars, get: () => undefined } as unknown as VenueRegistry;
}

describe('lake instruments refresh', () => {
  it('逐市场写 instrument.json，索引按 instrumentId 合并而非覆盖', async () => {
    const at = await freshRoot();
    const usdm = driverOf('binance', 'usdm', [instrument('binance', 'usdm', 'BTCUSDT')]);
    const spot = driverOf('binance', 'spot', [
      instrument('binance', 'spot', 'BTCUSDT'),
      instrument('binance', 'spot', 'ETHUSDT'),
    ]);
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([usdm, spot]),
      now: () => NOW,
      warn: () => {},
    });
    expect(await refresher.maybeRefresh()).toMatchObject({ markets: 2, instruments: 3 });
    const cache = cacheAt(at);
    expect(cache.instrumentCount()).toBe(3);
    expect(cache.symbolsOf('binance', 'spot')).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(cache.symbolsOf('binance', 'usdm')).toEqual(['BTCUSDT']);
    expect(await exists(instrumentPath(at, 'binance', 'spot', 'ETHUSDT'))).toBe(true);

    // 幂等：再刷一次不产生重复条目。
    expect(await refresher.maybeRefresh(true)).toMatchObject({ markets: 2, instruments: 3 });
    expect(cacheAt(at).instrumentCount()).toBe(3);
  });

  it('刷新后删掉本轮目录没有的旧标的（退市/改名不留脏行）', async () => {
    const at = await freshRoot();
    const cache = cacheAt(at);
    cache.replaceInstruments([
      instrument('binance', 'spot', 'OLDUSDT'),
      instrument('binance', 'spot', 'BTCUSDT'),
    ], 1);
    expect(cache.symbolsOf('binance', 'spot')).toEqual(['BTCUSDT', 'OLDUSDT']);

    const spot = driverOf('binance', 'spot', [instrument('binance', 'spot', 'BTCUSDT')]);
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([spot]),
      now: () => NOW,
      warn: () => {},
    });
    await refresher.maybeRefresh(true);
    expect(cacheAt(at).symbolsOf('binance', 'spot')).toEqual(['BTCUSDT']);
  });

  it('TTL：未到期直接跳过，到期/force 才再问上游', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW,
      warn: () => {},
    });
    expect(await refresher.maybeRefresh()).toBeDefined();
    expect(await refresher.maybeRefresh()).toBeUndefined();
    expect(list).toHaveBeenCalledTimes(1);

    // 在途的一份会合流：定时器与启动刷新撞上时不跑两遍。
    const gated = deferred<readonly InstrumentFile[]>();
    const slow = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: vi.fn(() => gated.promise) })]),
      now: () => NOW + 2 * INSTRUMENT_REFRESH_MS,
      warn: () => {},
    });
    const first = slow.maybeRefresh();
    const second = slow.maybeRefresh();
    expect(second).toBe(first);
    gated.resolve([instrument('fake', 'spot', 'AAA')]);
    await expect(first).resolves.toMatchObject({ markets: 1 });
    expect(refresher.lastRefreshAt()).toBe(NOW);

    const later = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW + INSTRUMENT_REFRESH_MS,
      warn: () => {},
    });
    expect(await later.maybeRefresh()).toBeDefined();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('TTL 跨进程：重启后的新实例先看盘上的刷新时刻，不到期不问上游', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const make = (now: number): ReturnType<typeof createInstrumentRefresher> => createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => now,
      warn: () => {},
    });

    await make(NOW).maybeRefresh();
    expect(list).toHaveBeenCalledTimes(1);

    // 一小时后重启：内存里的 lastAt 是空的，只能靠盘上那份。
    const restarted = make(NOW + 3_600_000);
    expect(await restarted.maybeRefresh()).toBeUndefined();
    expect(list).toHaveBeenCalledTimes(1);
    expect(restarted.lastRefreshAt()).toBe(NOW);

    // 满一天后重启：照常刷，并把新时刻写回。
    const expiredAt = NOW + INSTRUMENT_REFRESH_MS;
    const expired = make(expiredAt);
    expect(await expired.maybeRefresh()).toBeDefined();
    expect(list).toHaveBeenCalledTimes(2);
    expect(cacheAt(at).meta(INSTRUMENT_REFRESHED_AT_KEY)).toBe(String(expiredAt));
  });

  it('盘上的刷新时刻坏掉或在未来时当作没有，不会把刷新永久关掉', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const refresherFor = (stamp: string, now: number): ReturnType<typeof createInstrumentRefresher> => {
      cacheAt(at).setMeta(INSTRUMENT_REFRESHED_AT_KEY, stamp);
      return createInstrumentRefresher({
        root: at,
        cache: () => cacheAt(at),
        registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
        now: () => now,
        warn: () => {},
      });
    };

    expect(await refresherFor('不是数字', NOW).maybeRefresh()).toBeDefined();
    // 改过钟：时刻在未来的那份不能把 `at - last` 变成负数。
    expect(await refresherFor(String(NOW + 86_400_000), NOW).maybeRefresh()).toBeDefined();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('同一 venue:marketType 被两个驱动声明时只刷一次（不并发抢同一个 instrument 路径）', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([
        driverOf('fake', 'spot', [], { listInstruments: list }),
        driverOf('fake', 'spot', [], { listInstruments: list }),
      ]),
      now: () => NOW,
      warn: () => {},
    });
    await expect(refresher.maybeRefresh()).resolves.toMatchObject({ markets: 1, instruments: 1 });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('全失败不推进 TTL，下一次立刻重试', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => { throw new Error('上游挂了'); });
    const warnings: string[] = [];
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW,
      warn: (message) => warnings.push(message),
    });
    expect(await refresher.maybeRefresh()).toEqual({ markets: 0, instruments: 0 });
    expect(refresher.lastRefreshAt()).toBeUndefined();
    expect(await refresher.maybeRefresh()).toEqual({ markets: 0, instruments: 0 });
    expect(list).toHaveBeenCalledTimes(2);
    expect(warnings.join('\n')).toContain('名录刷新失败');
    expect(cacheAt(at).instrumentCount()).toBe(0);
  });
});

describe('lake instruments on the runtime', () => {
  it('start 刷新名录；/lake/markets 报出标的数；索引缺失时只报未知且不写盘', async () => {
    const at = await freshRoot();
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [instrument('fake', 'spot', 'AAA')])],
      now: () => NOW,
    });
    await runtime.start();
    // 初始刷新在后台跑：等到索引落盘（start 不再 await 它）。
    await waitFor(async () => cacheAt(at).instrumentCount() > 0);
    expect(cacheAt(at).symbolsOf('fake', 'spot')).toEqual(['AAA']);
    // 名录入库，新湖的市场不再被当成「0 标的」。
    const res = fakeRes();
    await runtime.handle(fakeReq('GET', '/lake/markets'), res as never, '/lake/markets');
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).markets[0]).toMatchObject({ venue: 'fake', marketType: 'spot', symbols: 1 });

    await runtime.stop();

    /*
     * 名录还没建的新湖（刷新失败）：/markets 不再逐市场问上游（那会卡住页面），
     * 只报 0 + symbolsIndexed:false，前端知道这是「未知」。
     * 名录在缓存里，可删 —— 删掉 `_cache` 就是「新湖」。
     */
    caches.get(at)?.close();
    caches.delete(at);
    await rm(join(at, '_cache'), { recursive: true, force: true });
    const cold = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [], { listInstruments: async () => { throw new Error('上游挂了'); } })],
      now: () => NOW,
    });
    await cold.start();
    const fallback = fakeRes();
    await cold.handle(fakeReq('GET', '/lake/markets'), fallback as never, '/lake/markets');
    expect(JSON.parse(fallback.body).markets[0]).toMatchObject({ symbols: 0, symbolsIndexed: false });
    expect(cacheAt(at).instrumentCount()).toBe(0);
    await cold.stop();
  });

  it('重启落在冷却期里：同一根再起一个运行时，不再问上游要名录', async () => {
    const at = await freshRoot();
    const firstList = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const first = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [], { listInstruments: firstList })],
      now: () => NOW,
    });
    await first.start();
    await waitFor(async () => cacheAt(at).instrumentCount() > 0);
    await first.stop();
    expect(firstList).toHaveBeenCalledTimes(1);

    // 一小时后的重启：内存状态全丢，只剩 `_cache/lake.sqlite` 里那份时刻。
    const secondList = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const second = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [], { listInstruments: secondList })],
      now: () => NOW + 3_600_000,
    });
    await second.start();
    // 名录刷新是后台跑的：给后台一拍的时间，真去拉了这里的调用数就会变。
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(secondList).not.toHaveBeenCalled();
    expect(cacheAt(at).symbolsOf('fake', 'spot')).toEqual(['AAA']);
    await second.stop();
  });

  it('初始刷新不挡启动与调度器第一拍：gated 目录就绪后索引才落盘', async () => {
    const at = await freshRoot();
    const gate = deferred<readonly InstrumentFile[]>();
    const list = vi.fn(() => gate.promise);
    const fetch = vi.fn(async () => ({ records: [bar(NOW - 86_400_000, 1, 1, 1, 1)] }));
    const driver = driverOf('fake', 'spot', [], { listInstruments: list });
    driver.bars.fetchBars = fetch;
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driver],
      now: () => NOW,
    });
    // 目录还是 pending 时 start 必须已经返回。
    await runtime.start();
    expect(list).toHaveBeenCalled();
    expect(cacheAt(at).instrumentCount()).toBe(0);

    // 调度器第一拍照常跑：建一条 static Intent —— 路由会立刻 fire-and-forget 踢一拍，
    // 取数发生、目录仍未就绪。（手动 `runtime.tick()` 会和这一拍重叠，被 in-flight
    // 守卫直接返回，所以这里等取数这个事实，而不是假设手动那一拍就是第一拍。）
    const res = fakeRes();
    await runtime.handle(fakeReq('POST', '/lake/downloads/static', JSON.stringify({
      venue: 'fake', marketType: 'spot',
      selector: { kind: 'list', symbols: ['AAA'] },
      kinds: ['trade'], tfs: ['5m'], from: NOW - 86_400_000, to: NOW,
    })), res as never, '/lake/downloads/static');
    expect(res.statusCode).toBe(202);
    await waitFor(async () => fetch.mock.calls.length > 0);
    expect(cacheAt(at).instrumentCount()).toBe(0);

    // 目录回来之后，后台刷新把索引写好。
    gate.resolve([instrument('fake', 'spot', 'AAA')]);
    await waitFor(async () => cacheAt(at).instrumentCount() > 0);
    expect(cacheAt(at).symbolsOf('fake', 'spot')).toEqual(['AAA']);
    await runtime.stop();
  });

  it('某个市场刷新失败不会 reject start（失败只 warn）', async () => {
    const at = await freshRoot();
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [], { listInstruments: async () => { throw new Error('上游挂了'); } })],
      now: () => NOW,
    });
    await expect(runtime.start()).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cacheAt(at).instrumentCount()).toBe(0);
    await runtime.stop();
  });

  it('并发有界：同时在途的上游调用不超过 concurrency', async () => {
    const at = await freshRoot();
    let active = 0;
    let maxActive = 0;
    const drivers = Array.from({ length: 10 }, (_, index) => driverOf(
      'fake', `m${index}`, [],
      {
        listInstruments: async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
          return [instrument('fake', `m${index}`, 'AAA')];
        },
      },
    ));
    const refresher = createInstrumentRefresher({
      root: at,
      cache: () => cacheAt(at),
      registry: registryOf(drivers),
      now: () => NOW,
      warn: () => {},
      concurrency: 3,
    });
    await expect(refresher.maybeRefresh()).resolves.toMatchObject({ markets: 10 });
    expect(maxActive).toBeLessThanOrEqual(3);
    expect(maxActive).toBeGreaterThan(1);
  });

  it('只读实例完全不刷新名录（不写 instrument.json / index）', async () => {
    const at = await freshRoot();
    const held = await acquireWriterLock(at);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [instrument('fake', 'spot', 'AAA')])],
      now: () => NOW,
    });
    await runtime.start();
    expect(cacheAt(at).instrumentCount()).toBe(0);
    expect(await exists(instrumentPath(at, 'fake', 'spot', 'AAA'))).toBe(false);
    await runtime.stop();
    await held?.release();
  });
});

function fakeRes(): { statusCode: number; body: string; setHeader(): void; end(body?: string): void } {
  const res = {
    statusCode: 0, body: '',
    setHeader() {},
    end(body?: string) { res.body = body ?? ''; },
  };
  return res;
}

function fakeReq(method: string, url: string, body?: string): never {
  const listeners: Record<string, ((chunk?: unknown) => void)[]> = { data: [], end: [], error: [] };
  const value = {
    method,
    url,
    on(event: 'data' | 'end' | 'error', fn: (chunk?: unknown) => void) { (listeners[event] ??= []).push(fn); },
  };
  queueMicrotask(() => {
    if (body !== undefined) for (const fn of listeners.data ?? []) fn(body);
    for (const fn of listeners.end ?? []) fn();
  });
  return value as never;
}
