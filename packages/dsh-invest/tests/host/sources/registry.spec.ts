/**
 * 插件数据源注册表:设置页显示的那份元数据。
 * @module tests/host/sources/registry
 */
import { describe, expect, it, vi } from 'vitest';
import { createSourceRegistry } from '../../../src/host/sources/registry.ts';

describe('createSourceRegistry', () => {
  it('注册、list 快照、disposer 幂等', () => {
    const registry = createSourceRegistry();
    const dispose = registry.register({ id: 'plugin-x', label: 'Plugin X', description: '来自插件' });
    expect(registry.list()).toEqual([
      { id: 'plugin-x', label: 'Plugin X', description: '来自插件' },
    ]);
    dispose();
    dispose();
    // 第二次调用是幂等的(不能把 revision 再推一次,也不能删掉别人)。
    dispose();
    expect(registry.list()).toEqual([]);
  });

  it('同 id 拒绝;空 id 拒绝;空 label 用 id', () => {
    const registry = createSourceRegistry();
    registry.register({ id: 'a', label: '' });
    expect(registry.list()[0]?.label).toBe('a');
    expect(() => registry.register({ id: 'a', label: 'again' })).toThrow(/已经注册/);
    expect(() => registry.register({ id: ' ', label: 'x' })).toThrow(/不能为空/);
  });

  it('disposer 之后再注册同 id 是允许的,新条目保留', () => {
    const registry = createSourceRegistry();
    const old = registry.register({ id: 'a', label: 'old' });
    old();
    registry.register({ id: 'a', label: 'new' });
    expect(registry.list()).toEqual([{ id: 'a', label: 'new' }]);
  });
});

describe('插件 venue', () => {
  /** 一个最小 venue:只为了让 `venues()` 能拿回同一个对象。 */
  const venue = (id = 'tencent') => ({
    id,
    provider: id,
    timeframes: ['1', 'D'],
    maxLimit: 320,
    notCoveredStatus: [],
    request: () => ({ url: `https://example.test/${id}` }),
    parse: () => [],
  });

  it('list 只投影元数据,venues 返回带函数的对象', () => {
    const registry = createSourceRegistry();
    const tencent = venue();
    registry.register({ id: 'tencent', label: '腾讯行情', venue: tencent });
    expect(registry.list()).toEqual([{
      id: 'tencent',
      label: '腾讯行情',
      venue: { id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320 },
    }]);
    expect(registry.venues()).toEqual([tencent]);
    // JSON 里不能出现函数被静默丢掉后的空对象。
    expect(JSON.parse(JSON.stringify(registry.list()))[0].venue).toEqual({
      id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320,
    });
  });

  it('venue id 不能为空', () => {
    const registry = createSourceRegistry();
    expect(() => registry.register({ id: 'x', label: 'X', venue: { ...venue(), id: ' ' } }))
      .toThrow(/venue id/);
  });

  it('venue id 不能与内置 provider 撞', () => {
    const registry = createSourceRegistry();
    expect(() => registry.register({ id: 'x', label: 'X', venue: venue('binance') }))
      .toThrow(/内置/);
  });

  it('同一注册表内 venue id 不能重复(即使 source id 不同)', () => {
    const registry = createSourceRegistry();
    registry.register({ id: 'a', label: 'A', venue: venue('tencent') });
    expect(() => registry.register({ id: 'b', label: 'B', venue: venue('tencent') }))
      .toThrow(/venue/);
  });

  it('disposer 同时移除元数据与 venue;signature 随注册表变化', () => {
    const registry = createSourceRegistry();
    const before = registry.signature();
    const dispose = registry.register({ id: 'tencent', label: '腾讯行情', venue: venue() });
    const registered = registry.signature();
    expect(registered).not.toBe(before);
    dispose();
    // 第二次调用是幂等的(不能把 revision 再推一次,也不能删掉别人)。
    dispose();
    expect(registry.list()).toEqual([]);
    expect(registry.venues()).toEqual([]);
    expect(registry.signature()).not.toBe(registered);
  });
});
