import { describe, expect, test } from 'vitest';
import { createDetailRegistry } from '../../src/host/detail/registry.ts';
import type { DetailProvider } from '../../src/shared/detail.ts';

const news: DetailProvider = {
  id: 'alpha:news',
  label: { zh: '甲', en: 'Alpha' },
  priority: 20,
  accepts: () => true,
  news: async () => ({ ok: true, data: { items: [] }, asOf: 1 }),
};

describe('createDetailRegistry', () => {
  test('只接受带命名空间、至少一个 section、双语 label 的 provider', () => {
    const registry = createDetailRegistry();
    expect(() => registry.register({ ...news, id: 'no-namespace' })).toThrow(/命名空间/);
    expect(() => registry.register({ ...news, id: 'alpha:empty', news: undefined })).toThrow(/section/);
    expect(() => registry.register({ ...news, id: 'alpha:label', label: { zh: '', en: 'x' } })).toThrow(/label/);
    expect(() => registry.register(news)).not.toThrow();
    expect(() => registry.register(news)).toThrow(/已经注册/);
  });

  test('providers() 过滤 accepts、按 priority + 注册序排序', () => {
    const registry = createDetailRegistry();
    registry.register({ ...news, id: 'a:high', priority: 10 });
    registry.register({ ...news, id: 'a:low', priority: 30 });
    registry.register({ ...news, id: 'a:reject', priority: 1, accepts: () => false });
    expect(registry.providers({ venue: 'tencent', ticker: '600519' }).map((p) => p.id))
      .toEqual(['a:high', 'a:low']);
  });

  test('accepts 抛错按 false；disposer 幂等且做身份检查', () => {
    const registry = createDetailRegistry();
    const dispose = registry.register({ ...news, id: 'a:throw', accepts: () => { throw new Error('x'); } });
    expect(registry.providers({ venue: 'tencent', ticker: '600519' })).toHaveLength(0);
    dispose();
    dispose();
    expect(registry.list()).toHaveLength(0);
  });

  test('list() 只投影 wire 安全字段并标出 sections', () => {
    const registry = createDetailRegistry();
    registry.register({
      ...news,
      id: 'a:both',
      profile: async () => ({ ok: true, data: { title: 'x', sections: [] }, asOf: 1 }),
    });
    expect(registry.list()).toEqual([
      {
        id: 'a:both',
        label: { zh: '甲', en: 'Alpha' },
        sections: ['news', 'profile'],
        priority: 20,
      },
    ]);
  });
});
