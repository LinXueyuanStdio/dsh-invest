/**
 * 指标库 SQLite：来源导入、revision、搜索、删源。
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { bundledManifest, type SourceInput } from '../../src/host/fetch.ts';
import { sha256Hex } from '../../src/host/schema.ts';
import { createIndicatorStore, OFFICIAL_SOURCE_URL } from '../../src/host/store.ts';

const ROOT = new URL('../fixtures/official/', import.meta.url);
const OPENMARKET = new URL('openmarket/index.json', ROOT).href;
const dirs: string[] = [];
const stores: ReturnType<typeof createIndicatorStore>[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const store of stores.splice(0)) store.close();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function storeOf(fetchBytes?: SourceInput['fetchBytes']) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-indicator-store-'));
  dirs.push(dir);
  const env = {
    DSH_E2E_ALLOW_LOOPBACK_SOURCES: '1',
  } as NodeJS.ProcessEnv;
  const file = join(dir, 'indicators.sqlite');
  const store = createIndicatorStore({ file, env, fetchBytes });
  stores.push(store);
  return { store, file };
}

describe('指标库存储', () => {
  it('首次离线载入官方指标，并按分类 / 关键词 / refs 搜索', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const store = createIndicatorStore({ file: ':memory:', env: {} });
    stores.push(store);
    await Promise.all([store.ensureOfficial(), store.ensureOfficial()]);
    expect(fetch).not.toHaveBeenCalled();
    const sources = store.listSources();
    expect(sources).toHaveLength(1);
    expect(sources[0]?.kind).toBe('official');
    expect(sources[0]?.count).toBe(143);
    expect(store.search().total).toBe(143);
    expect(store.search({ categories: ['trend'] }).items.every((item) => item.family === 'trend')).toBe(true);
    const ema = store.search({ q: 'ema', limit: 10 });
    expect(ema.total).toBeGreaterThan(0);
    expect(ema.items[0]?.nameZh.length).toBeGreaterThan(0);
    const refs = store.search({ refs: ['dsh-invest-official-indicators:filters/kalman'] });
    expect(refs.total).toBe(1);
    expect(refs.items[0]?.externalKey).toBe('filters/kalman');
    const source = store.readSource(refs.items[0]!.id);
    expect(source?.source).toContain('//@version=6');
    expect(source?.sourceHash).toHaveLength(64);
  });

  it('在原有 404 占位记录上安装内置库，断网检查和更新不影响本地状态', async () => {
    const fetchBytes = vi.fn().mockRejectedValue(new Error('offline'));
    const { store, file } = await storeOf(fetchBytes);
    const db = new DatabaseSync(file);
    try {
      db.exec(`
        INSERT INTO sources (id, slug, kind, url, transport, title_zh, title_en, description_zh, description_en,
          version, revision, format_version, index_sha256, enabled, trusted, fetched_at, last_error)
        VALUES ('previous', 'dsh-invest-official-indicators', 'official', 'https://example.org/old.json', 'local',
          '官方指标库', 'Official', '', '', '0.0.0', 0, 1, '', 1, 1, '', 'HTTP 404')
      `);
    } finally {
      db.close();
    }
    await store.ensureOfficial();
    expect(fetchBytes).not.toHaveBeenCalled();
    const [source] = store.listSources();
    expect(source).toMatchObject({ id: 'previous', url: OFFICIAL_SOURCE_URL, transport: 'https', count: 143 });
    expect(source?.lastError).toBeUndefined();
    await expect(store.previewSource('previous')).rejects.toThrow('offline');
    await expect(store.refresh('previous')).rejects.toThrow('offline');
    expect(store.listSources()).toEqual([source]);
    expect(store.search().total).toBe(143);
  });

  it('检查只取索引，确认后只取改变的源码，重启保留新版和收藏', async () => {
    const fetchBytes = vi.fn<NonNullable<SourceInput['fetchBytes']>>();
    const { store, file } = await storeOf(fetchBytes);
    await store.ensureOfficial();
    const original = store.listSources()[0]!;
    const manifest = bundledManifest();
    const pine = '//@version=6\nplot(open)';
    const first = manifest.indicators[0]!;
    const id = store.search({ refs: [manifest.slug + ':' + first.key] }).items[0]!.id;
    store.favorite(id, true);
    const next = {
      ...JSON.parse(manifest.raw),
      revision: manifest.revision + 1,
      indicators: [
        { ...first, version: '2.0.0', source: { type: 'file', url: './changed.pine', sha256: sha256Hex(pine) } },
        ...manifest.indicators.slice(1),
      ],
    };
    const requests: string[] = [];
    const updatedUrl = new URL('./changed.pine', OFFICIAL_SOURCE_URL).href;
    let response = 'bad hash';
    fetchBytes.mockImplementation(async (url, init) => {
      requests.push(url);
      expect(init?.redirect).toBe('manual');
      expect(init?.maxBytes).toBe(url === OFFICIAL_SOURCE_URL ? 8 * 1024 * 1024 : 200 * 1024);
      if (url === OFFICIAL_SOURCE_URL) return { status: 200, bytes: new TextEncoder().encode(JSON.stringify(next)) };
      if (url === updatedUrl) return { status: 200, bytes: new TextEncoder().encode(response) };
      throw new Error('意外的请求 ' + url);
    });
    expect(await store.previewSource(original.id)).toMatchObject({ updated: 1, inserted: 0, removed: 0 });
    expect(requests).toEqual([OFFICIAL_SOURCE_URL]);
    expect(store.listSources()).toEqual([original]);
    await expect(store.refresh(original.id)).rejects.toThrow(/sha256/);
    expect(store.listSources()).toEqual([original]);
    requests.length = 0;
    response = pine;
    await store.refresh(original.id);
    expect(requests).toEqual([OFFICIAL_SOURCE_URL, updatedUrl]);
    const reopened = createIndicatorStore({ file, env: {} });
    stores.push(reopened);
    await reopened.ensureOfficial();
    expect(reopened.listSources()[0]?.revision).toBe(next.revision);
    expect(reopened.search({ favorite: true }).items[0]?.id).toBe(id);
    expect(reopened.readSource(id)?.source).toBe(pine);
    expect(requests).toHaveLength(2);
  });

  it('导入第三方 fixture，按源过滤并可移除', async () => {
    const { store } = await storeOf();
    await store.ensureOfficial();
    const imported = await store.importSource({ url: OPENMARKET, trusted: true });
    expect(imported.inserted).toBe(28);
    expect(store.search({ sourceKind: 'thirdparty' }).total).toBe(28);
    expect(store.search({ sourceIds: [imported.source.id] }).total).toBe(28);
    expect(store.listSources().map((one) => one.slug)).toEqual(['dsh-invest-official-indicators', 'openmarket-indicators']);
    store.removeSource(imported.source.id);
    expect(store.search({ sourceKind: 'thirdparty' }).total).toBe(0);
  });

  it('同 revision 内容变化时拒绝，旧 revision 仍然可读', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-indicator-tamper-'));
    dirs.push(dir);
    const file = join(dir, 'index.json');
    const base = {
      format: 'dsh-invest-indicators', formatVersion: 1, slug: 'acme-indicators',
      version: '1.0.0', revision: 1, title: { zh: 'Acme', en: 'Acme' },
      description: { zh: '测试', en: 'Test' },
      indicators: [{
        key: 'trend/ema', title: { zh: '均线', en: 'EMA' },
        description: { zh: '指数均线', en: 'Exponential average' }, family: 'trend',
        overlay: true, plots: [{ id: 'ema', title: { zh: 'EMA', en: 'EMA' } }],
        version: '1.0.0', source: { type: 'inline', pine: '//@version=6\nplot(close)' },
      }],
    };
    await writeFile(file, JSON.stringify(base), 'utf8');
    const url = pathToFileURL(file).toString();
    const { store } = await storeOf();
    await store.importSource({ url, trusted: true });
    expect(store.search().total).toBe(1);
    await writeFile(file, JSON.stringify({ ...base, title: { zh: '篡改', en: 'Changed' } }), 'utf8');
    await expect(store.importSource({ url, trusted: true })).rejects.toThrow(/篡改/);
    expect(store.search().items[0]?.nameZh).toBe('均线');
  });

  it('回退到历史 revision，恢复旧标题与源码', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-indicator-rollback-'));
    dirs.push(dir);
    const file = join(dir, 'index.json');
    const base = {
      format: 'dsh-invest-indicators', formatVersion: 1, slug: 'acme-indicators',
      version: '1.0.0', revision: 1, title: { zh: 'Acme', en: 'Acme' },
      description: { zh: '测试', en: 'Test' },
      indicators: [{
        key: 'trend/ema', title: { zh: '均线', en: 'EMA' },
        description: { zh: '指数均线', en: 'Exponential average' }, family: 'trend',
        overlay: true, plots: [{ id: 'ema', title: { zh: 'EMA', en: 'EMA' } }],
        version: '1.0.0', source: { type: 'inline', pine: '//@version=6\nplot(close)' },
      }],
    };
    await writeFile(file, JSON.stringify(base), 'utf8');
    const url = pathToFileURL(file).toString();
    const { store } = await storeOf();
    const first = await store.importSource({ url, trusted: true });
    await writeFile(file, JSON.stringify({
      ...base, revision: 2, version: '1.0.1',
      indicators: [{ ...base.indicators[0], title: { zh: '新均线', en: 'New EMA' }, version: '1.0.1', source: { type: 'inline', pine: '//@version=6\nplot(high)' } }],
    }), 'utf8');
    const preview = await store.previewSource(first.source.id);
    expect(preview).toMatchObject({ currentRevision: 1, revision: 2, updated: 1, inserted: 0, removed: 0 });
    await store.importSource({ url, trusted: true });
    expect(store.search().items[0]?.nameZh).toBe('新均线');
    const restored = store.rollback(first.source.id, 1);
    expect(restored.revision).toBe(1);
    expect(store.search().items[0]?.nameZh).toBe('均线');
    expect(store.readSource(store.search().items[0]!.id)?.source).toContain('plot(close)');
    expect(store.revisions(first.source.id).map((one) => one.revision)).toEqual([2, 1]);
  });

  it('分页只作用于指标库结果', async () => {
    const { store } = await storeOf();
    await store.ensureOfficial();
    const first = store.search({ limit: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    expect(first.nextOffset).toBe(50);
    const second = store.search({ limit: 50, offset: 50 });
    expect(second.items).toHaveLength(50);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  });
});
