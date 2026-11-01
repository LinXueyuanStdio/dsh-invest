/**
 * 宿主入口:apply 交给核心的那一条源必须带 venue。
 * @module tests/index
 */

import { describe, expect, it, vi } from 'vitest';
import { apply, name } from '../src/index.ts';

describe('apply', () => {
  it('名字是包名', () => {
    expect(name).toBe('dsh-invest-provider-tencent');
  });

  it('动态注入 investSources,注册 tencent / equity / stock', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let callback: ((injected: { get(name: string): unknown }) => void) | undefined;
    apply({ inject: (_deps, fn) => { callback = fn; } });
    expect(callback).toBeDefined();

    const registered: Array<Record<string, unknown>> = [];
    callback?.({ get: () => ({ register: (one: Record<string, unknown>) => { registered.push(one); return () => {}; } }) });
    expect(registered).toHaveLength(1);
    expect(registered[0]).toMatchObject({
      id: 'tencent',
      label: '腾讯行情',
      assetClass: 'equity',
      marketType: 'stock',
      order: 10,
    });
    const venue = registered[0]?.['venue'] as { id?: string; timeframes?: readonly string[] };
    expect(venue.id).toBe('tencent');
    expect(venue.timeframes).toContain('D');
  });
});
