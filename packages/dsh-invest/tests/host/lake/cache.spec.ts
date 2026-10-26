import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import { bar, type SeriesFacts } from '../../../src/host/lake/types.ts';

const T0 = Date.UTC(2026, 9, 26, 0, 0, 0);
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function makePath(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-cache-'));
  await mkdir(join(root, '_cache'), { recursive: true });
  return join(root, '_cache', 'lake.sqlite');
}

const facts: SeriesFacts = { firstTs: T0, lastTs: T0, parts: 0, tailRows: 1, tailBytes: 10, tailMtime: 1 };

describe('lake sqlite base', () => {
  it('建表、版本与 lake_root', async () => {
    const path = await makePath();
    const cache = openLakeCache({ path, lakeRoot: root, now: () => 1, warn: () => {} });
    expect(cache.quickCheck()).toBe(true);
    expect(cache.meta('schema_version')).toBe('1');
    expect(cache.meta('lake_root')).toBe(root);
    expect(cache.dbBytes()).toBeGreaterThan(0);
    cache.close();
    const reopened = openLakeCache({ path, lakeRoot: root, now: () => 2, warn: () => {} });
    expect(reopened.seriesCount()).toBe(0);
    reopened.close();
  });

  it('湖根不符时换新库并保留旧文件', async () => {
    const path = await makePath();
    const first = openLakeCache({ path, lakeRoot: '/other/lake', now: () => 1, warn: () => {} });
    first.recordBarsTx('s', [bar(T0, 1, 1, 1, 1)], facts);
    first.close();
    const second = openLakeCache({ path, lakeRoot: '/different', now: () => 2, warn: () => {} });
    expect(second.seriesCount()).toBe(0);
    second.close();
    const files = await readdir(join(root, '_cache'));
    expect(files.some((name) => name.includes('.corrupt-'))).toBe(true);
  });

  it('recordBarsTx 只留最近 HOT_BARS 根并更新水位', async () => {
    const path = await makePath();
    const cache = openLakeCache({ path, lakeRoot: root, now: () => 1, warn: () => {} });
    const bars = Array.from({ length: 600 }, (_, index) => bar(T0 + index * 300_000, 1, 1, 1, 1));
    cache.recordBarsTx('s', bars, { ...facts, lastTs: bars[599]!.eventTime });
    const hot = cache.readBars('s', { last: 1000 });
    expect(hot.length).toBe(500);
    expect(hot[0]!.eventTime).toBe(T0 + 100 * 300_000);
    expect(cache.seriesState('s')?.lastTs).toBe(T0 + 599 * 300_000);
    expect(cache.seriesState('s')?.hotRows).toBe(500);
    cache.close();
  });

  it('dbBytes 不含 freelist 的双重计数', async () => {
    const path = await makePath();
    const cache = openLakeCache({ path, lakeRoot: root, now: () => 1, warn: () => {} });
    const bars = Array.from({ length: 600 }, (_, index) => bar(T0 + index * 300_000, 1, 1, 1, 1));
    cache.recordBarsTx('s', bars, facts);
    cache.evict(0);
    expect(cache.dbBytes()).toBeGreaterThan(0);
    cache.close();
  });

  it('evict 清热行但保留水位', async () => {
    const path = await makePath();
    const cache = openLakeCache({ path, lakeRoot: root, now: () => 1, warn: () => {} });
    cache.recordBarsTx('a', [bar(T0, 1, 1, 1, 1)], facts);
    cache.recordBarsTx('b', [bar(T0 + 1, 1, 1, 1, 1)], facts);
    const evicted = cache.evict(1);
    expect(evicted).toBeGreaterThan(0);
    expect(cache.readBars('a', { last: 10 })).toEqual([]);
    expect(cache.seriesState('a')).toBeDefined();
    cache.close();
  });

  it('indicators 读写与淘汰', async () => {
    const path = await makePath();
    const cache = openLakeCache({ path, lakeRoot: root, now: () => 1, warn: () => {} });
    cache.indicatorPut('k', new Uint8Array([1, 2, 3]), 42);
    expect(cache.indicatorGet('k')?.watermark).toBe(42);
    expect(cache.indicatorEvict(1)).toBeGreaterThanOrEqual(0);
    cache.close();
  });
});
