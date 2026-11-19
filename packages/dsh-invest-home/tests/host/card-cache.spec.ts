/**
 * 卡片快照 SQLite 的判据:缺库不造、写才建、批量原子、三个上限、坏行不连坐。
 *
 * 缓存是加速层:读不到最多退回等推送,写不进去最多下一帧再试。所以这里钉的是
 * 「失败不升级」—— 缺库/坏库/坏行都不该让发现页起不来,也不该把一份错误的旧值
 * 冒充成新数据。
 */

import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BadCardCacheArgsError,
  createCardCacheDb,
  type CardCacheDb,
} from '../../src/host/card-cache.ts';
import type { CardCacheWrite } from '../../src/shared/card-cache.ts';

let dir = '';
const opened: CardCacheDb[] = [];

function file(name = 'card-cache'): string {
  return join(dir, `${name}.sqlite`);
}

function open(path: string, options: {
  readonly now?: () => number;
  readonly maxEntries?: number;
  readonly maxAgeMs?: number;
} = {}): CardCacheDb {
  const db = createCardCacheDb({
    file: path,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.maxEntries === undefined ? {} : { maxEntries: options.maxEntries }),
    ...(options.maxAgeMs === undefined ? {} : { maxAgeMs: options.maxAgeMs }),
  });
  opened.push(db);
  return db;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-home-card-cache-'));
});

afterEach(() => {
  for (const db of opened.splice(0)) db.dispose();
  rmSync(dir, { recursive: true, force: true });
});

describe('缺失与写入', () => {
  it('读缺库给空表且不建文件;写才建库并落条目', async () => {
    const path = file();
    const db = open(path, { now: () => 1_000 });

    expect(await db.read()).toEqual({ status: 'ready', entries: [] });
    expect(existsSync(path)).toBe(false);

    await db.write([{
      dataset: 'eastmoney:hot-stocks',
      params: { limit: 20, market: 'cn' },
      data: { rows: [{ ticker: '600519', name: '贵州茅台' }] },
      asOf: 999,
    }]);
    expect(existsSync(path)).toBe(true);

    const snapshot = await db.read();
    expect(snapshot.status).toBe('ready');
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]).toMatchObject({
      dataset: 'eastmoney:hot-stocks',
      data: { rows: [{ ticker: '600519', name: '贵州茅台' }] },
      asOf: 999,
      cachedAt: 1_000,
    });
  });

  it('参数键序不同是同一个主键,后写覆盖先写', async () => {
    const path = file();
    let now = 1_000;
    const db = open(path, { now: () => now });
    await db.write([{
      dataset: 'x:y',
      params: { limit: 20, market: 'cn' },
      data: { n: 1 },
      asOf: 1,
    }]);
    now = 2_000;
    await db.write([{
      dataset: 'x:y',
      params: { market: 'cn', limit: 20 },
      data: { n: 2 },
      asOf: 2,
    }]);

    const snapshot = await db.read();
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.data).toEqual({ n: 2 });
    expect(snapshot.entries[0]?.asOf).toBe(2);
  });

  it('没有参数与空对象是同一个主键', async () => {
    const path = file();
    const db = open(path);
    await db.write([{ dataset: 'x:y', data: { n: 1 }, asOf: 1 }]);
    await db.write([{ dataset: 'x:y', params: {}, data: { n: 2 }, asOf: 2 }]);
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
    await db.write([{ dataset: 'x:y', data: { n: 1 }, asOf: 1 }]);
    now = 11_001;
    expect((await db.read()).entries).toHaveLength(0);
  });

  it('写时裁掉过期行与超出条目上限的最旧行', async () => {
    const path = file();
    let now = 1_000;
    const db = open(path, { now: () => now, maxEntries: 2, maxAgeMs: 10_000 });
    for (const n of [1, 2, 3]) {
      now += 100;
      await db.write([{ dataset: `x:${n}`, data: { n }, asOf: n }]);
    }
    const snapshot = await db.read();
    expect(snapshot.entries.map((entry) => entry.dataset).sort()).toEqual(['x:2', 'x:3']);

    now += 10_001;
    await db.write([{ dataset: 'x:4', data: { n: 4 }, asOf: 4 }]);
    const later = await db.read();
    expect(later.entries.map((entry) => entry.dataset)).toEqual(['x:4']);
  });

  it('一次写最多 8 条', async () => {
    const path = file();
    const db = open(path);
    const entries = Array.from({ length: 9 }, (_, index) => ({
      dataset: `x:${index}`,
      data: { n: index },
      asOf: index,
    }));
    await expect(db.write(entries)).rejects.toBeInstanceOf(BadCardCacheArgsError);
    await expect(db.write([])).resolves.toEqual({ written: 0 });
  });
});

describe('拒绝坏输入', () => {
  it('非法条目整批拒绝,一条都不落', async () => {
    const path = file();
    const db = open(path);
    const bad: unknown[] = [
      { dataset: '', data: { n: 1 }, asOf: 1 },
      { dataset: 'x:y', data: { n: 1 }, asOf: Number.NaN },
      { dataset: 'x:y', data: undefined, asOf: 1 },
      { dataset: 'x:y', params: [1, 2], data: { n: 1 }, asOf: 1 },
      { dataset: 'x:y', data: { big: 'x'.repeat(300 * 1024) }, asOf: 1 },
    ];
    for (const entry of bad) {
      await expect(db.write([entry as CardCacheWrite])).rejects.toBeInstanceOf(BadCardCacheArgsError);
    }
    expect((await db.read()).entries).toHaveLength(0);
  });

  it('参数不是普通对象时拒绝', async () => {
    const path = file();
    const db = open(path);
    await expect(db.write([{
      dataset: 'x:y',
      params: new Date(0) as unknown as Record<string, unknown>,
      data: { n: 1 },
      asOf: 1,
    }])).rejects.toBeInstanceOf(BadCardCacheArgsError);
  });
});

describe('坏库与坏行', () => {
  it('打不开的文件读成 unavailable,不抛', async () => {
    const path = file('broken');
    writeFileSync(path, 'not a sqlite database, just text'.repeat(64));
    const db = open(path);
    const snapshot = await db.read();
    expect(snapshot.status).toBe('unavailable');
    expect(snapshot.entries).toEqual([]);
    expect(typeof snapshot.detail).toBe('string');
  });

  it('坏库写时保留现场后重建', async () => {
    const path = file('heal');
    writeFileSync(path, 'not a sqlite database, just text'.repeat(64));
    const db = open(path);
    expect((await db.read()).status).toBe('unavailable');

    await expect(db.write([{ dataset: 'x:good', data: { n: 1 }, asOf: 1 }])).resolves.toEqual({ written: 1 });
    expect((await db.read()).entries.map((entry) => entry.dataset)).toEqual(['x:good']);
    expect(readdirSync(dir).some((name) => name.startsWith('heal.sqlite.corrupt-'))).toBe(true);
  });

  it('单条坏行跳过,其它行照常返回', async () => {
    const path = file();
    const db = open(path);
    await db.write([{ dataset: 'x:good', data: { n: 1 }, asOf: 1 }]);
    db.dispose();
    const raw = new DatabaseSync(path);
    raw.prepare(
      'INSERT INTO card_cache (dataset, params, version, payload, as_of, cached_at)'
      + ' VALUES (?, ?, ?, ?, ?, ?)',
    ).run('x:bad', '{}', 1, '{not json', 2, Date.now());
    raw.close();

    const reopened = open(path);
    const snapshot = await reopened.read();
    expect(snapshot.status).toBe('ready');
    expect(snapshot.entries.map((entry) => entry.dataset)).toEqual(['x:good']);
  });
});

describe('生命周期', () => {
  it('释放之后读写都抛错,重复释放不抛', async () => {
    const path = file();
    const db = open(path);
    db.dispose();
    db.dispose();
    await expect(db.read()).rejects.toThrow('已释放');
    await expect(db.write([])).rejects.toThrow('已释放');
  });
});
