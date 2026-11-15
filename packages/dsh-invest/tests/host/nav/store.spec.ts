/**
 * 导航偏好的 SQLite 存储：表结构、UPSERT、未知行保留、坏库重建。
 */

import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createNavPreferencesStore, type NavPreferencesStore } from '../../../src/host/nav/store.ts';
import { NAV_PREFERENCE_SCHEMA_VERSION } from '../../../src/shared/nav.ts';

let dir = '';
let store: NavPreferencesStore | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-nav-store-'));
});

afterEach(async () => {
  store?.close();
  store = undefined;
  await rm(dir, { recursive: true, force: true });
});

/** 本次测试的库路径。 */
function file(): string {
  return join(dir, '.dsh-invest', 'preferences.sqlite');
}

/** 直接开库读 schema 事实。 */
function inspect(): { version: number; columns: string[] } {
  const db = new DatabaseSync(file());
  try {
    const version = Number((db.prepare('PRAGMA user_version').get() as Record<string, unknown>)['user_version'] ?? 0);
    const columns = (db.prepare('PRAGMA table_info(nav_preferences)').all() as Array<Record<string, unknown>>)
      .map((row) => String(row['name']));
    return { version, columns };
  } finally {
    db.close();
  }
}

describe('nav_preferences 表', () => {
  test('空库读出空表；打开即建表并写 schema 版本', async () => {
    store = createNavPreferencesStore({ file: file(), now: () => 1000 });
    expect(await store.read()).toEqual({
      schemaVersion: NAV_PREFERENCE_SCHEMA_VERSION,
      pages: [],
      updatedAt: 0,
    });
    const facts = inspect();
    expect(facts.version).toBe(NAV_PREFERENCE_SCHEMA_VERSION);
    expect(facts.columns).toEqual(['page_id', 'position', 'visible', 'updated_at']);
  });

  test('写入按数组顺序落 position；重读按 position 返回', async () => {
    store = createNavPreferencesStore({ file: file(), now: () => 2000 });
    await store.write([
      { id: 'strategy', visible: true },
      { id: 'chart', visible: true },
      { id: 'watchlist', visible: false },
    ]);
    const document = await store.read();
    expect(document.pages).toEqual([
      { id: 'strategy', position: 0, visible: true, updatedAt: 2000 },
      { id: 'chart', position: 1, visible: true, updatedAt: 2000 },
      { id: 'watchlist', position: 2, visible: false, updatedAt: 2000 },
    ]);
    expect(document.updatedAt).toBe(2000);
  });

  test('重复保存是 UPSERT；未提交的旧行保留（插件暂时缺席也不丢偏好）', async () => {
    store = createNavPreferencesStore({ file: file(), now: () => 3000 });
    await store.write([{ id: 'chart', visible: true }, { id: 'watchlist', visible: true }]);
    await store.write([{ id: 'chart', visible: false }]);
    const document = await store.read();
    expect(document.pages.map((row) => [row.id, row.visible])).toEqual([
      ['chart', false],
      ['watchlist', true],
    ]);
  });

  test('close 后重开仍然读得到；坏库挪到 .corrupt-* 后重建', async () => {
    store = createNavPreferencesStore({ file: file(), now: () => 4000 });
    await store.write([{ id: 'chart', visible: true }]);
    store.close();
    store = createNavPreferencesStore({ file: file(), now: () => 5000 });
    expect((await store.read()).pages.map((row) => row.id)).toEqual(['chart']);

    store.close();
    store = undefined;
    await writeFile(file(), 'this is not a sqlite database', 'utf8');
    store = createNavPreferencesStore({ file: file(), now: () => 6000 });
    expect(await store.read()).toEqual({
      schemaVersion: NAV_PREFERENCE_SCHEMA_VERSION,
      pages: [],
      updatedAt: 0,
    });
    const names = await readdir(join(dir, '.dsh-invest'));
    expect(names.some((name) => name.startsWith('preferences.sqlite.corrupt-'))).toBe(true);
  });

  test('非法提交直接拒绝（存储层也守一道，不依赖路由）', async () => {
    store = createNavPreferencesStore({ file: file() });
    await expect(store.write([{ id: '', visible: true }])).rejects.toThrow();
    await expect(store.write([
      { id: 'chart', visible: true },
      { id: 'chart', visible: false },
    ])).rejects.toThrow();
  });
});
