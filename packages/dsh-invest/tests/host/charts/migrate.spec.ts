/**
 * 旧 `chart.json` → `charts/{slug}/chart.json` 的迁移。
 *
 * 三个起点（只有旧文件 / 只有 charts / 都没有）与三个崩溃窗口都要能自愈：
 * 判据是「旧文件在 + 目标缺」，不是「`charts/` 在不在」。丢掉这条会让一份好好的
 * 老图永远躺在 `.dsh-invest/chart.json` 里没人看得见。
 * @module tests/host/charts/migrate
 */

import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  chartsRoot,
  legacyDir,
  legacyFile,
  migrateLegacy,
} from '../../../src/host/charts/migrate.ts';
import { DEFAULT_CHART_DOCUMENT } from '../../../src/shared/document.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-migrate-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 文件是否存在。 */
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** 写一份旧文档（父目录一并建）。 */
async function writeLegacy(document: unknown = { ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE:BTCUSDT', timeframe: '60' }): Promise<void> {
  await mkdir(join(dir, '.dsh-invest'), { recursive: true });
  await writeFile(legacyFile(dir), JSON.stringify(document), 'utf8');
}

describe('有旧文件', () => {
  test('复制进 charts/{slug}/，.bak 一起复制，旧文件移到 legacy/', async () => {
    await writeLegacy();
    await writeFile(`${legacyFile(dir)}.bak`, 'backup', 'utf8');

    const moved = await migrateLegacy({ root: dir });

    expect(moved?.slug).toBe('binance-btcusdt-60');
    expect(moved?.from).toBe(legacyFile(dir));
    expect(await readFile(join(chartsRoot(dir), moved!.slug, 'chart.json'), 'utf8'))
      .toContain('BINANCE:BTCUSDT');
    expect(await readFile(join(chartsRoot(dir), moved!.slug, 'chart.json.bak'), 'utf8')).toBe('backup');
    expect(await exists(join(legacyDir(dir), 'chart.json'))).toBe(true);
    expect(await exists(join(legacyDir(dir), 'chart.json.bak'))).toBe(true);
    expect(await exists(legacyFile(dir))).toBe(false);
  });

  test('再跑一次 → undefined（旧文件已经归档），legacy 不动', async () => {
    await writeLegacy();
    await migrateLegacy({ root: dir });
    const before = await stat(join(legacyDir(dir), 'chart.json'));
    expect(await migrateLegacy({ root: dir })).toBeUndefined();
    expect((await stat(join(legacyDir(dir), 'chart.json'))).mtimeMs).toBe(before.mtimeMs);
  });

  test('崩在中间：目标目录已建、chart.json 缺失 → 仍然复制（自愈）', async () => {
    await writeLegacy();
    await mkdir(join(chartsRoot(dir), 'binance-btcusdt-60'), { recursive: true });

    const moved = await migrateLegacy({ root: dir });

    expect(moved?.slug).toBe('binance-btcusdt-60');
    expect(await exists(join(chartsRoot(dir), moved!.slug, 'chart.json'))).toBe(true);
  });

  test('旧文件是坏 JSON → 不中止，slug 落 chart，内容原样复制', async () => {
    await mkdir(join(dir, '.dsh-invest'), { recursive: true });
    await writeFile(legacyFile(dir), '{ oops', 'utf8');

    const moved = await migrateLegacy({ root: dir });

    expect(moved?.slug).toBe('chart');
    expect(await readFile(join(chartsRoot(dir), 'chart', 'chart.json'), 'utf8')).toBe('{ oops');
  });

  test('旧文件没有 .bak → 只复制主文件，不报错', async () => {
    await writeLegacy();
    const moved = await migrateLegacy({ root: dir });
    expect(moved).toBeDefined();
    expect(await exists(join(chartsRoot(dir), moved!.slug, 'chart.json.bak'))).toBe(false);
  });

  test('文档带 name 时 slug 用 name', async () => {
    await writeLegacy({ ...DEFAULT_CHART_DOCUMENT, name: 'BTC Spot', symbol: 'BINANCE:BTCUSDT', timeframe: '60' });
    expect((await migrateLegacy({ root: dir }))?.slug).toBe('btc-spot');
  });

  test('目标 slug 已被占用 → 追加序号，不覆盖已有的图', async () => {
    await mkdir(join(chartsRoot(dir), 'binance-btcusdt-60'), { recursive: true });
    await writeFile(join(chartsRoot(dir), 'binance-btcusdt-60', 'chart.json'), '{"schemaVersion":1}', 'utf8');
    await writeLegacy();

    const moved = await migrateLegacy({ root: dir });

    expect(moved?.slug).toBe('binance-btcusdt-60-2');
    expect(await readFile(join(chartsRoot(dir), 'binance-btcusdt-60', 'chart.json'), 'utf8'))
      .toBe('{"schemaVersion":1}');
  });
});

describe('没有旧文件', () => {
  test('→ undefined，且不建 charts/（读不产生写）', async () => {
    expect(await migrateLegacy({ root: dir })).toBeUndefined();
    expect(await exists(join(dir, '.dsh-invest'))).toBe(false);
  });

  test('charts/ 里已有图也不影响：仍然 undefined', async () => {
    await mkdir(join(chartsRoot(dir), 'btc'), { recursive: true });
    expect(await migrateLegacy({ root: dir })).toBeUndefined();
    expect((await readdir(chartsRoot(dir)))).toEqual(['btc']);
  });
});
