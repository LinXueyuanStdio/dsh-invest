/**
 * 源清单的 localStorage 持久化:寿命、坏值降级与逐行校验。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { readStoredSources, writeStoredSources, SOURCES_STORAGE_KEY } from '../../src/client/sources-storage.ts';

const row = (id: string) => ({ id, label: { zh: id, en: id }, assetClass: 'crypto' });

beforeEach(() => { localStorage.clear(); });

describe('sources-storage', () => {
  it('写入后能读回投影', () => {
    writeStoredSources([row('tencent')], 1000);
    expect(readStoredSources(1000)?.map((one) => one.id)).toEqual(['tencent']);
  });

  it('超过 24 h 不返回', () => {
    writeStoredSources([row('tencent')], 0);
    expect(readStoredSources(24 * 3600 * 1000)).toBeDefined();
    expect(readStoredSources(24 * 3600 * 1000 + 1)).toBeUndefined();
  });

  it('值坏掉 / 键不存在时返回 undefined', () => {
    localStorage.setItem(SOURCES_STORAGE_KEY, '{not json');
    expect(readStoredSources()).toBeUndefined();
    localStorage.removeItem(SOURCES_STORAGE_KEY);
    expect(readStoredSources()).toBeUndefined();
  });

  it('坏行丢弃，label 缺失的行用 id 补', () => {
    writeStoredSources([row('a'), { id: '' } as never, { id: 'b', label: { zh: '', en: '' } } as never], 0);
    expect(readStoredSources(0)?.map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('全部是坏行时按没有缓存处理', () => {
    writeStoredSources([{ id: '' } as never, { id: '  ' } as never], 0);
    expect(readStoredSources(0)).toBeUndefined();
  });

  it('写失败（配额/隐私模式）不抛错', () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } } as unknown as Storage;
    expect(() => { writeStoredSources([row('a')], 0, storage); }).not.toThrow();
  });
});
