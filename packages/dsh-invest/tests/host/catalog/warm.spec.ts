/**
 * 目录预热:把「当前所有可枚举源」按并发上限写进索引。
 *
 * 它只做后台补充,不阻塞搜索;同一 venue 同时只跑一份,过期(默认 24h)的才重拉。
 */

import { describe, expect, it, vi } from 'vitest';
import { createCatalogWarmer } from '../../../src/host/catalog/warm.ts';
import type { CatalogIndex } from '../../../src/host/catalog/index.ts';
import type { FeedSymbolsResult, HostFeed, VenueSymbol } from '../../../src/host/feed/index.ts';

/** 一个只记写入了什么的索引替身。 */
function fakeIndex(): CatalogIndex & { writes: Array<{ venue: string; rows: number; at: number }> } {
  const writes: Array<{ venue: string; rows: number; at: number }> = [];
  const fetched = new Map<string, number>();
  return {
    writes,
    replaceVenue(venue, symbols, at) {
      writes.push({ venue, rows: symbols.length, at });
      fetched.set(venue, at);
      return true;
    },
    search() { return { q: '', rows: [], total: 0, limit: 0 }; },
    symbol() { return undefined; },
    status() { return { available: true, rows: 0, venues: [] }; },
    venueFetchedAt(venue) { return fetched.get(venue); },
    close() { /* noop */ },
  };
}

/** 一个按 venue 返回固定目录的 feed。 */
function fakeFeed(
  delay: (venue: string) => number = () => 0,
  fail: readonly string[] = [],
): HostFeed & { calls: string[]; maxConcurrent: number } {
  const calls: string[] = [];
  let active = 0;
  const feed = {
    calls,
    maxConcurrent: 0,
    async bars() { throw new Error('不该读 K 线'); },
    async symbols(venue: string): Promise<FeedSymbolsResult> {
      calls.push(venue);
      active += 1;
      feed.maxConcurrent = Math.max(feed.maxConcurrent, active);
      try {
        await new Promise((resolve) => { setTimeout(resolve, delay(venue)); });
        if (fail.includes(venue)) throw new Error(`${venue} 上游挂了`);
        return {
          symbols: [{ ticker: `${venue.toUpperCase()}USDT`, description: 'X / USDT' }] as VenueSymbol[],
          asOf: 1,
        };
      } finally {
        active -= 1;
      }
    },
  };
  return feed;
}

const flush = async (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('catalog warmer', () => {
  it('并发有上限,每个 venue 只写一次', async () => {
    const index = fakeIndex();
    const feed = fakeFeed(() => 5);
    const warmer = createCatalogWarmer({ index, concurrency: 3, now: () => 100 });
    const status = warmer.warm(['a', 'b', 'c', 'd', 'e'], feed);
    expect(status.running).toBe(true);
    await warmer.waitForIdle();
    expect(feed.maxConcurrent).toBeLessThanOrEqual(3);
    expect(index.writes.map((one) => one.venue).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(warmer.status()).toMatchObject({ running: false, total: 5, done: 5, failed: 0 });
  });

  it('24h 内已写过的 venue 跳过;force 重拉', async () => {
    const index = fakeIndex();
    const feed = fakeFeed();
    const warmer = createCatalogWarmer({ index, now: () => 100, ttlMs: 1_000 });
    index.replaceVenue('a', [], 900);
    warmer.warm(['a', 'b'], feed);
    await warmer.waitForIdle();
    expect(feed.calls).toEqual(['b']);

    index.replaceVenue('a', [], 100);
    warmer.warm(['a'], feed, { force: true });
    await warmer.waitForIdle();
    expect(feed.calls).toEqual(['b', 'a']);
  });

  it('同一个 venue 在飞行中重复请求不会发两次', async () => {
    const index = fakeIndex();
    const feed = fakeFeed(() => 10);
    const warmer = createCatalogWarmer({ index, concurrency: 2 });
    warmer.warm(['a'], feed);
    warmer.warm(['a'], feed);
    await warmer.waitForIdle();
    expect(feed.calls).toEqual(['a']);
  });

  it('单个 venue 失败不拖垮其它,状态留下失败计数与原因', async () => {
    const index = fakeIndex();
    const feed = fakeFeed(() => 0, ['b']);
    const warn = vi.fn();
    const warmer = createCatalogWarmer({ index, warn });
    warmer.warm(['a', 'b', 'c'], feed);
    await warmer.waitForIdle();
    expect(index.writes.map((one) => one.venue).sort()).toEqual(['a', 'c']);
    const status = warmer.status();
    expect(status).toMatchObject({ running: false, total: 3, done: 2, failed: 1 });
    expect(status.lastError).toContain('b');
    // 界面要能说出「哪个源失败」并重试;只有计数不够。
    expect(status.failures).toEqual([{ venue: 'b', message: 'b 上游挂了' }]);
    expect(warn).toHaveBeenCalled();
  });

  it('失败的 venue 成功一次后从失败列表里移除', async () => {
    const index = fakeIndex();
    let failB = true;
    const feed = {
      async bars() { throw new Error('不该读 K 线'); },
      async symbols(venue: string): Promise<FeedSymbolsResult> {
        if (venue === 'b' && failB) throw new Error('b 上游挂了');
        return { symbols: [{ ticker: `${venue.toUpperCase()}USDT` }] as VenueSymbol[], asOf: 1 };
      },
    } as unknown as HostFeed;
    const warmer = createCatalogWarmer({ index });
    warmer.warm(['a', 'b'], feed);
    await warmer.waitForIdle();
    expect(warmer.status().failures?.map((one) => one.venue)).toEqual(['b']);
    failB = false;
    warmer.warm(['b'], feed, { force: true });
    await warmer.waitForIdle();
    expect(warmer.status().failures).toEqual([]);
  });

  it('waitForIdle 在没有任务时立即 resolve', async () => {
    const warmer = createCatalogWarmer({ index: fakeIndex() });
    await expect(warmer.waitForIdle()).resolves.toBeUndefined();
    await flush();
  });
});
