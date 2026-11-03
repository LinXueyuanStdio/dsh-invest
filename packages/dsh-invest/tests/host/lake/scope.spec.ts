import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SCOPE, readScope, ScopeConflictError, sinceToMs, validateScope, writeScope,
} from '../../../src/host/lake/scope.ts';

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

const now = Date.UTC(2026, 9, 26, 0, 0, 0);

describe('lake scope', () => {
  it('sinceToMs 支持相对与绝对', () => {
    expect(sinceToMs('-90d', now)).toBe(now - 90 * 86_400_000);
    expect(sinceToMs('-2y', now)).toBe(now - 730 * 86_400_000);
    expect(sinceToMs('2024-01-01', now)).toBe(Date.parse('2024-01-01'));
    expect(sinceToMs('nonsense', now)).toBeUndefined();
  });

  it('validateScope 拒绝缺字段', () => {
    expect(validateScope({ version: 1, revision: 1, subscriptions: [{ venue: 'binance' }] })).toBeUndefined();
    expect(validateScope({ version: 1, revision: 1, subscriptions: [] })).toBeDefined();
    expect(validateScope(DEFAULT_SCOPE)).toBeDefined();
  });

  it('缺失或损坏时回落默认', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-scope-'));
    expect((await readScope(root)).revision).toBe(1);
    await mkdir(join(root, '_meta'), { recursive: true });
    await writeFile(join(root, '_meta', 'subscriptions.json'), '{bad json');
    // 缺省订阅现在是**空**(读即订阅):损坏的文件回落成「什么都不采」,
    // 而不是回落到「全市场常驻」—— 后者正是那个把链路占满的旧默认值。
    expect((await readScope(root)).subscriptions).toEqual([]);
  });

  it('写入 revision+1，冲突抛 ScopeConflictError', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-scope-'));
    const first = await writeScope(root, DEFAULT_SCOPE);
    expect(first.revision).toBe(2);
    expect(JSON.parse(await readFile(join(root, '_meta', 'subscriptions.json'), 'utf8')).revision).toBe(2);
    await expect(writeScope(root, DEFAULT_SCOPE, 1)).rejects.toBeInstanceOf(ScopeConflictError);
    const third = await writeScope(root, DEFAULT_SCOPE, 2);
    expect(third.revision).toBe(3);
  });
});
