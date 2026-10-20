/**
 * `charts/index.json` 的读写。
 *
 * 索引是**可重建的投影**（开着哪些 tab、当前是哪个），所以它刻意与 `chart.json`
 * 不同：坏了就当没有、不建 `.bak`、不设 CAS。这几条正是本文件要钉住的不对称。
 * @module tests/host/charts/index-store
 */

import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  EMPTY_INDEX,
  parseIndex,
  readIndex,
  writeIndex,
} from '../../../src/host/charts/index-store.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-index-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('parseIndex', () => {
  test('合法输入原样保留', () => {
    expect(parseIndex({ schemaVersion: 1, open: ['btc', 'eth'], active: 'eth' }))
      .toEqual({ schemaVersion: 1, open: ['btc', 'eth'], active: 'eth' });
  });

  test('open 过滤非法 slug 并去重，保持顺序', () => {
    expect(parseIndex({ schemaVersion: 1, open: ['btc', 'btc', '../x', 'active', 'eth'], active: 'btc' }))
      .toEqual({ schemaVersion: 1, open: ['btc', 'eth'], active: 'btc' });
  });

  test('active 不在 open 里 → null', () => {
    expect(parseIndex({ schemaVersion: 1, open: ['btc'], active: 'nope' }))
      .toEqual({ schemaVersion: 1, open: ['btc'], active: null });
  });

  test('版本不认识 / 不是对象 / open 不是数组 → undefined', () => {
    expect(parseIndex({ schemaVersion: 2, open: [], active: null })).toBeUndefined();
    expect(parseIndex('nope')).toBeUndefined();
    expect(parseIndex({ schemaVersion: 1, open: 'btc', active: null })).toBeUndefined();
  });
});

describe('readIndex', () => {
  test('文件不存在 → undefined（调用方要能区分「第一次」）', async () => {
    expect(await readIndex(join(dir, 'charts', 'index.json'))).toBeUndefined();
  });

  test('坏 JSON → undefined', async () => {
    const file = join(dir, 'index.json');
    await writeFile(file, '{');
    expect(await readIndex(file)).toBeUndefined();
  });

  test('版本不对 → undefined', async () => {
    const file = join(dir, 'index.json');
    await writeFile(file, JSON.stringify({ schemaVersion: 2, open: [], active: null }));
    expect(await readIndex(file)).toBeUndefined();
  });
});

describe('writeIndex', () => {
  test('写 → 读 往返一致，且不留临时文件', async () => {
    const file = join(dir, 'charts', 'index.json');
    await writeIndex(file, { schemaVersion: 1, open: ['btc'], active: 'btc' });
    expect(await readIndex(file)).toEqual({ schemaVersion: 1, open: ['btc'], active: 'btc' });
    expect((await readdir(join(dir, 'charts'))).filter((name) => name.includes('.tmp'))).toEqual([]);
  });

  test('父目录不存在也能写（第一次用这个工作区）', async () => {
    const file = join(dir, 'deep', 'nested', 'index.json');
    await writeIndex(file, { ...EMPTY_INDEX, open: ['a'], active: 'a' });
    expect(await readIndex(file)).toEqual({ schemaVersion: 1, open: ['a'], active: 'a' });
  });

  test('覆盖写：旧内容不残留', async () => {
    const file = join(dir, 'index.json');
    await mkdir(dir, { recursive: true });
    await writeIndex(file, { schemaVersion: 1, open: ['a', 'b'], active: 'b' });
    await writeIndex(file, { schemaVersion: 1, open: ['a'], active: 'a' });
    expect(await readIndex(file)).toEqual({ schemaVersion: 1, open: ['a'], active: 'a' });
  });
});

describe('writeIndex 的失败路径', () => {
  test('rename 失败：抛出，并把临时文件清掉', async () => {
    const file = join(dir, 'charts', 'index.json');
    // 目标位置被一个目录占着：rename 一定失败。
    await mkdir(file, { recursive: true });
    await expect(writeIndex(file, { schemaVersion: 1, open: [], active: null })).rejects.toThrow();
    const leftovers = (await readdir(join(dir, 'charts'))).filter((name) => name.includes('.tmp'));
    expect(leftovers).toEqual([]);
  });
});
