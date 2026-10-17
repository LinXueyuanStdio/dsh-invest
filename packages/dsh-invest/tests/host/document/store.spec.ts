/**
 * 文档存储的落盘纪律。
 *
 * 钉四件事:首次读**自动建默认文档**;坏文件**永不覆盖**,优先用 `.bak` 恢复;
 * **版本不认识不降级**(不是损坏,不该被当成损坏绕过);每次覆盖前先把上一版
 * 拷成 `.bak`,而且写入是"临时文件 → fsync → rename",所以读到的 `chart.json`
 * 只可能是完整的某一版。
 * @module tests/host/document/store
 */

import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createDocumentStore } from '../../../src/host/document/store.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument } from '../../../src/shared/document.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-store-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 工作区里的权威文件路径(父目录刻意先不存在)。 */
function chartFile(): string {
  return join(dir, '.dsh-invest', 'chart.json');
}

/** 备份文件。 */
function backupFile(): string {
  return `${chartFile()}.bak`;
}

/** 文件是否存在。 */
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** 读成 JSON(调用方保证文件是合法 JSON)。 */
async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

/** 一份合法但非默认的文档。 */
function custom(): ChartDocument {
  return {
    ...DEFAULT_CHART_DOCUMENT,
    revision: 3,
    symbol: 'BINANCE:ETHUSDT',
    timeframe: '1D',
    view: { from: 10, to: 20 },
  };
}

/** 把文档写进主文件(不经 store;用来铺现场)。 */
async function seed(doc: ChartDocument): Promise<void> {
  await mkdir(join(dir, '.dsh-invest'), { recursive: true });
  await writeFile(chartFile(), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

describe('load:首次读取', () => {
  test('文件不存在:自动建默认文档并落盘,source 是 default', async () => {
    const store = createDocumentStore({ file: chartFile() });
    const loaded = await store.load();
    expect(loaded).toMatchObject({ ok: true, source: 'default' });
    if (!loaded.ok) return;
    expect(loaded.doc).toEqual(DEFAULT_CHART_DOCUMENT);
    // 真的落盘了(否则"第一次打开"每次都从头开始)。
    expect(await readJson(chartFile())).toEqual(DEFAULT_CHART_DOCUMENT);
    // 首次没有"上一版"可备份。
    expect(await exists(backupFile())).toBe(false);
  });

  test('父目录不存在时自动创建', async () => {
    await mkdir(dir, { recursive: true });
    expect(await exists(join(dir, '.dsh-invest'))).toBe(false);
    await createDocumentStore({ file: chartFile() }).load();
    expect((await stat(join(dir, '.dsh-invest'))).isDirectory()).toBe(true);
  });

  test('第二次读取就是 file(默认文档已经落盘)', async () => {
    const first = createDocumentStore({ file: chartFile() });
    await first.load();
    const second = createDocumentStore({ file: chartFile() });
    const loaded = await second.load();
    expect(loaded).toMatchObject({ ok: true, source: 'file' });
  });

  test('合法文件:原样读回,source 是 file', async () => {
    await seed(custom());
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: true, source: 'file' });
    if (!loaded.ok) return;
    expect(loaded.doc).toEqual(custom());
  });

  test('读不认识的版本 → not-implemented(不迁移)', async () => {
    const tooNew = { ...custom(), schemaVersion: 99 };
    await seed(tooNew as unknown as ChartDocument);
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: false, code: 'not-implemented' });
    // 文件没被改写。
    expect(await readJson(chartFile())).toEqual(tooNew);
  });
});

describe('load:坏文件与备份', () => {
  test('非法 JSON + 合法备份 → 用备份,且损坏文件一个字节都不动', async () => {
    await seed(custom());
    // 先把上一版复制成备份,再把主文件弄坏。
    const corrupt = '{ "schemaVersion": 1, "revision": ';
    await writeFile(backupFile(), `${JSON.stringify({ ...custom(), revision: 2 })}\n`, 'utf8');
    await writeFile(chartFile(), corrupt, 'utf8');

    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: true, source: 'backup' });
    if (!loaded.ok) return;
    expect(loaded.doc.revision).toBe(2);
    // 坏文件留着给人看(覆盖它等于销毁唯一现场)。
    expect(await readFile(chartFile(), 'utf8')).toBe(corrupt);
  });

  test('形状不对(不是 JSON 语法错)+ 合法备份 → 也用备份', async () => {
    await seed(custom());
    await writeFile(backupFile(), `${JSON.stringify(custom())}\n`, 'utf8');
    await writeFile(chartFile(), JSON.stringify({ schemaVersion: 1, revision: 0 }), 'utf8');
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: true, source: 'backup' });
  });

  test('坏文件且没有备份 → 默认文档,但损坏文件不被覆盖、也不凭空造备份', async () => {
    await seed(custom());
    const corrupt = 'not json at all';
    await writeFile(chartFile(), corrupt, 'utf8');
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: true, source: 'default' });
    if (!loaded.ok) return;
    expect(loaded.doc).toEqual(DEFAULT_CHART_DOCUMENT);
    expect(await readFile(chartFile(), 'utf8')).toBe(corrupt);
    expect(await exists(backupFile())).toBe(false);
  });

  test('坏文件且备份也坏 → 默认文档', async () => {
    await seed(custom());
    await writeFile(chartFile(), 'broken', 'utf8');
    await writeFile(backupFile(), 'also broken', 'utf8');
    expect(await createDocumentStore({ file: chartFile() }).load())
      .toMatchObject({ ok: true, source: 'default' });
  });

  test('主文件版本不认识时**不去**翻备份(版本不是损坏)', async () => {
    await seed(custom());
    await writeFile(backupFile(), `${JSON.stringify({ ...custom(), revision: 1 })}\n`, 'utf8');
    await writeFile(chartFile(), JSON.stringify({ ...custom(), schemaVersion: 99 }), 'utf8');
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: false, code: 'not-implemented' });
  });

  test('主文件坏了、备份是更新的版本 → not-implemented(不静默降级成默认)', async () => {
    await seed(custom());
    await writeFile(chartFile(), 'broken', 'utf8');
    await writeFile(backupFile(), JSON.stringify({ ...custom(), schemaVersion: 99 }), 'utf8');
    expect(await createDocumentStore({ file: chartFile() }).load())
      .toMatchObject({ ok: false, code: 'not-implemented' });
  });

  test('文件读不出来(路径是目录)→ 默认文档,且目录还在', async () => {
    await mkdir(chartFile(), { recursive: true });
    const loaded = await createDocumentStore({ file: chartFile() }).load();
    expect(loaded).toMatchObject({ ok: true, source: 'default' });
    expect((await stat(chartFile())).isDirectory()).toBe(true);
  });
});

describe('commit:原子写与备份', () => {
  test('提交后 revision +1,而 .bak 恰好是上一版', async () => {
    const store = createDocumentStore({ file: chartFile() });
    await store.load();
    const before = await readFile(chartFile(), 'utf8');

    const result = await store.commit({ symbol: 'BINANCE:ETHUSDT' }, 0);
    expect(result).toEqual({ ok: true, revision: 1 });

    const after = await readJson(chartFile()) as ChartDocument;
    expect(after.symbol).toBe('BINANCE:ETHUSDT');
    expect(after.revision).toBe(1);
    // 备份是**上一版**的字节,不是"再序列化一次"的结果。
    expect(await readFile(backupFile(), 'utf8')).toBe(before);
  });

  test('一次提交之后,再提交一次:备份跟着走到中间那一版', async () => {
    const store = createDocumentStore({ file: chartFile() });
    await store.load();
    await store.commit({ timeframe: '1D' }, 0);
    const middle = await readFile(chartFile(), 'utf8');
    await store.commit({ timeframe: '5' }, 1);
    expect(await readFile(backupFile(), 'utf8')).toBe(middle);
  });

  test('浅合并:未知字段保留,数组整块替换', async () => {
    await seed({
      ...DEFAULT_CHART_DOCUMENT,
      futureField: 'keep',
      studies: [{
        id: 's1', language: 'pine', visible: true, title: 't', source: 'plot(close)',
      }],
    } as ChartDocument);
    const store = createDocumentStore({ file: chartFile() });
    await store.load();
    const result = await store.commit({ studies: [] }, 0);
    expect(result).toEqual({ ok: true, revision: 1 });
    const after = await readJson(chartFile()) as ChartDocument;
    expect(after.studies).toEqual([]);
    expect((after as unknown as Record<string, unknown>).futureField).toBe('keep');
  });

  test('提交到不认识的版本:not-implemented,且一个字节都不写', async () => {
    const tooNew = { ...custom(), schemaVersion: 99 };
    await seed(tooNew as unknown as ChartDocument);
    const store = createDocumentStore({ file: chartFile() });
    expect(await store.commit({ symbol: 'X' }, 0))
      .toMatchObject({ ok: false, code: 'not-implemented' });
    expect(await readJson(chartFile())).toEqual(tooNew);
  });

  test('写入失败时 reject,目标文件不变,也不留临时文件', async () => {    // 目标路径是个目录:copyFile 会 EISDIR —— 这是最容易真实发生的写失败形态
    // (用户手贱在同名路径上建了目录),而它必须在"替换目标"之前失败。
    await mkdir(chartFile(), { recursive: true });
    const store = createDocumentStore({ file: chartFile() });
    await store.load();
    await expect(store.commit({ symbol: 'X' }, 0)).rejects.toThrow();
    expect((await stat(chartFile())).isDirectory()).toBe(true);
    const entries = await readdir(join(dir, '.dsh-invest'));
    expect(entries).toEqual(['chart.json']);
  });
});
