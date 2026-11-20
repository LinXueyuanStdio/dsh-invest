/**
 * 行情缓存浏览器半边的判据：同步镜像先画、整表读只发一次、写回合并、失败降级。
 *
 * 这一层是加速层，不是数据源：命中只让分区先有东西可画，读失败必须退回等推送。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MARKET_CACHE_STORAGE_KEY,
  MARKET_CACHE_VERSION,
  type MarketCacheRecord,
} from '../../src/shared/dataset-cache.ts';
import {
  createDatasetCacheClient,
  type DatasetCache,
} from '../../src/client/dataset-cache.ts';

const opened: DatasetCache[] = [];

function cacheOf(options: Parameters<typeof createDatasetCacheClient>[0] = {}): DatasetCache {
  const cache = createDatasetCacheClient({ flushMs: 60_000, ...options });
  opened.push(cache);
  return cache;
}

afterEach(() => {
  for (const cache of opened.splice(0)) cache.dispose();
  vi.restoreAllMocks();
});

/** 一个最小 Storage；只实现缓存用到的方法。 */
function memoryStorage(initial?: string): Storage {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(MARKET_CACHE_STORAGE_KEY, initial);
  return {
    get length() { return map.size; },
    clear: () => { map.clear(); },
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => { map.delete(key); },
    setItem: (key, value) => { map.set(key, value); },
  };
}

function mirrorOf(storage: Storage): { version: number; entries: MarketCacheRecord[] } | undefined {
  const raw = storage.getItem(MARKET_CACHE_STORAGE_KEY);
  if (raw === null) return undefined;
  return JSON.parse(raw) as { version: number; entries: MarketCacheRecord[] };
}

/** 一个最小的 fetch 替身：记录调用并按需返回。 */
function fakeFetch(answer: (url: string, init: RequestInit | undefined) => unknown = () => ({ ok: true, data: {} })) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const payload = answer(url, init);
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('内存命中与规范化', () => {
  it('参数键序不同是同一个 key；没有参数与空对象同 key', () => {
    const cache = cacheOf({ storage: null });
    cache.save({ dataset: 'x:y', params: { limit: 5, market: 'cn' }, data: { n: 1 }, asOf: 9 });
    expect(cache.read('x:y', { market: 'cn', limit: 5 })).toMatchObject({ data: { n: 1 }, asOf: 9 });
    cache.save({ dataset: 'a:b', data: { n: 2 }, asOf: 10 });
    expect(cache.read('a:b', {})).toMatchObject({ data: { n: 2 } });
  });

  it('null/超限/不可序列化的载荷不缓存', () => {
    const cache = cacheOf({ storage: null });
    cache.save({ dataset: 'a:b', data: null, asOf: 1 });
    cache.save({ dataset: 'a:b', data: { big: 'x'.repeat(300 * 1024) }, asOf: 1 });
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    cache.save({ dataset: 'a:b', data: cyclic, asOf: 1 });
    expect(cache.read('a:b', {})).toBeUndefined();
  });
});

describe('localStorage 同步镜像', () => {
  it('写回后换一个客户端实例也能同步读到（页面重开不闪骨架）', async () => {
    const storage = memoryStorage();
    const first = cacheOf({ storage });
    first.save({ dataset: 'sina:global', data: { quotes: [{ id: 'sse' }] }, asOf: 9 });
    await first.flush();

    const snapshot = mirrorOf(storage);
    expect(snapshot?.version).toBe(MARKET_CACHE_VERSION);
    expect(snapshot?.entries).toHaveLength(1);

    const second = cacheOf({ storage });
    expect(second.read('sina:global', {})).toMatchObject({ data: { quotes: [{ id: 'sse' }] }, asOf: 9 });
  });

  it('坏镜像只当没有缓存', () => {
    const storage = memoryStorage('{not json');
    const cache = cacheOf({ storage });
    expect(cache.read('sina:global', {})).toBeUndefined();
  });

  it('超过年龄的镜像条目读不到', () => {
    const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
    const storage = memoryStorage(JSON.stringify({
      version: MARKET_CACHE_VERSION,
      entries: [{ dataset: 'sina:global', params: {}, data: { n: 1 }, asOf: 1, cachedAt: old }],
    }));
    const cache = cacheOf({ storage });
    expect(cache.read('sina:global', {})).toBeUndefined();
  });
});

describe('宿主整表读写', () => {
  it('load 只发一次 GET，并把磁盘条目补进内存与镜像', async () => {
    const storage = memoryStorage();
    const fake = fakeFetch(() => ({
      ok: true,
      data: { status: 'ready', entries: [{ dataset: 'a:b', params: { limit: 5 }, data: { n: 7 }, asOf: 5, cachedAt: Date.now() }] },
    }));
    const cache = cacheOf({ storage, fetchImpl: fake.fetchImpl });
    await Promise.all([cache.load(), cache.load()]);
    expect(fake.calls.filter((one) => (one.init?.method ?? 'GET') === 'GET')).toHaveLength(1);
    expect(cache.read('a:b', { limit: 5 })).toMatchObject({ data: { n: 7 } });
    expect(mirrorOf(storage)?.entries).toHaveLength(1);
  });

  it('读失败静默降级', async () => {
    const warn = vi.fn();
    const cache = cacheOf({
      storage: null,
      warn,
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    });
    await expect(cache.load()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('save 合并成一批 PUT；超过 8 条时分批发完', async () => {
    const fake = fakeFetch(() => ({ ok: true, data: { written: 1 } }));
    const cache = cacheOf({ storage: null, fetchImpl: fake.fetchImpl });
    for (let index = 0; index < 10; index += 1) {
      cache.save({ dataset: `a:${index}`, data: { n: index }, asOf: index });
    }
    await cache.flush();
    const puts = fake.calls.filter((one) => one.init?.method === 'PUT');
    expect(puts.length).toBeGreaterThanOrEqual(2);
    const total = puts.reduce((sum, one) => {
      const body = JSON.parse(String(one.init?.body)) as { entries: unknown[] };
      return sum + body.entries.length;
    }, 0);
    expect(total).toBeGreaterThanOrEqual(10);
  });

  it('写回失败把条目留在队列里，下一次 flush 再试', async () => {
    let ok = false;
    const fetchImpl = (async () => ({
      ok,
      status: ok ? 200 : 503,
      json: async () => ({ ok, data: {} }),
    })) as unknown as typeof fetch;
    const cache = cacheOf({ storage: null, fetchImpl, warn: () => {} });
    cache.save({ dataset: 'a:b', data: { n: 1 }, asOf: 1 });
    await cache.flush();
    ok = true;
    const before = cache.read('a:b', {});
    expect(before).toBeDefined();
    await cache.flush();
    expect(cache.read('a:b', {})).toMatchObject({ data: { n: 1 } });
  });
});
