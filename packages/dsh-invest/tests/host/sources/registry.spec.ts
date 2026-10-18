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
