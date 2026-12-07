/**
 * 行情快照 SQLite 的判据：缺库不造、写才建、参数规范化、三个上限、坏行不连坐。
 *
 * 缓存是加速层：读不到最多退回等推送，写不进去最多下一帧再试。所以这里钉的是
 * 「失败不升级」—— 缺库/坏库/坏行都不该让行情页起不来，也不该把一份错误的旧值
 * 冒充成新数据。
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BadMarketCacheArgsError,
  createMarketCacheDb,
  type MarketCacheDb,
} from '../../src/host/dataset-cache.ts';

let dir = '';
const opened: MarketCacheDb[] = [];

function file(name = 'datasets'): string {
  return join(dir, `${name}.sqlite`);
}

function open(path: string, options: {
  readonly now?: () => number;
  readonly maxEntries?: number;
  readonly maxAgeMs?: number;
} = {}): MarketCacheDb {
  const db = createMarketCacheDb({
    file: path,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.maxEntries === undefined ? {} : { maxEntries: options.maxEntries }),
    ...(options.maxAgeMs === undefined ? {} : { maxAgeMs: options.maxAgeMs }),
  });
  opened.push(db);
  return db;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-market-cache-'));
});

afterEach(() => {
  for (const db of opened.splice(0)) db.dispose();
  rmSync(dir, { recursive: true, force: true });
});

describe('缺失与写入', () => {
  it('读缺库给空表且不建文件；写才建库并落条目', async () => {
    const path = file();
    const db = open(path, { now: () => 1_000 });

    expect(await db.read()).toEqual({ status: 'ready', entries: [] });
    expect(existsSync(path)).toBe(false);

    await db.write([{
      dataset: 'sina:global',
      data: { quotes: [{ id: 'sse', price: 3_500 }], unavailable: [] },
      asOf: 999,
    }]);
    expect(existsSync(path)).toBe(true);

    const snapshot = await db.read();
    expect(snapshot.status).toBe('ready');
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]).toMatchObject({
      dataset: 'sina:global',
      params: {},
      data: { quotes: [{ id: 'sse', price: 3_500 }], unavailable: [] },
      asOf: 999,
      cachedAt: 1_000,
    });
  });

  it('参数键序不同是同一个主键，后写覆盖先写', async () => {
    const path = file();
    let now = 1_000;
    const db = open(path, { now: () => now });
    await db.write([{
      dataset: 'eastmoney:a-share-movers',
      params: { limit: 5, market: 'cn' },
      data: { gainers: [{ ticker: 'a' }] },
      asOf: 1,
    }]);
    now = 2_000;
    await db.write([{
      dataset: 'eastmoney:a-share-movers',
      params: { market: 'cn', limit: 5 },
      data: { gainers: [{ ticker: 'b' }] },
      asOf: 2,
    }]);

    const snapshot = await db.read();
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.data).toEqual({ gainers: [{ ticker: 'b' }] });
    expect(snapshot.entries[0]?.asOf).toBe(2);
  });

  it('没有参数与空对象是同一个主键', async () => {
    const path = file();
    const db = open(path);
    await db.write([{ dataset: 'eastmoney:breadth', data: { rising: 1 }, asOf: 1 }]);
    await db.write([{ dataset: 'eastmoney:breadth', params: {}, data: { rising: 2 }, asOf: 2 }]);
    const snapshot = await db.read();
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.params).toEqual({});
  });
});

describe('上限', () => {
  it('读时丢掉超过年龄的条目', async () => {
    const path = file();
    let now = 10_000;
    const db = open(path, { now: () => now, maxAgeMs: 1_000 });
    await db.write([{ dataset: 'a:b', data: { n: 1 }, asOf: 1 }]);
    now = 11_001;
    expect((await db.read()).entries).toHaveLength(0);
  });

  it('超过条目上限时淘汰最旧的', async () => {
    const path = file();
    let now = 1_000;
    const db = open(path, { now: () => now, maxEntries: 2 });
    for (const dataset of ['a:1', 'a:2', 'a:3']) {
      now += 10;
      await db.write([{ dataset, data: { n: dataset }, asOf: now }]);
    }
    const snapshot = await db.read();
    expect(snapshot.entries.map((one) => one.dataset)).toEqual(['a:3', 'a:2']);
  });

  it('一次最多写 8 条，非法条目整批拒绝', async () => {
    const path = file();
    const db = open(path);
    const entries = Array.from({ length: 9 }, (_, index) => ({
      dataset: `a:${index}`,
      data: { n: index },
      asOf: index,
    }));
    await expect(db.write(entries)).rejects.toBeInstanceOf(BadMarketCacheArgsError);
    await expect(db.write([{ dataset: '', data: { n: 1 }, asOf: 1 }]))
      .rejects.toBeInstanceOf(BadMarketCacheArgsError);
    await expect(db.write([{ dataset: 'a:1', data: null, asOf: 1 }]))
      .rejects.toBeInstanceOf(BadMarketCacheArgsError);
    expect((await db.read()).entries).toHaveLength(0);
  });
});

describe('坏库与释放', () => {
  it('坏库只读成不可用 + 空表，不抛', async () => {
    const path = file('broken');
    writeFileSync(path, 'not a sqlite database');
    const db = open(path);
    const snapshot = await db.read();
    expect(snapshot.status).toBe('unavailable');
    expect(snapshot.entries).toEqual([]);
    expect(snapshot.detail).toBeTruthy();
  });

  it('dispose 幂等；之后读抛错', async () => {
    const db = open(file());
    db.dispose();
    db.dispose();
    await expect(db.read()).rejects.toThrow();
  });
});
