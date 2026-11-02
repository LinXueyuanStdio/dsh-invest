/**
 * 宿主入口:apply 交给核心的两个面都必须带得上实现。
 * @module tests/index
 */

import { describe, expect, it, vi } from 'vitest';
import { apply, name } from '../src/index.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

/** 一张只记账的注册表。 */
function table<T>() {
  const entries: T[] = [];
  return {
    entries,
    register(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

/** 造一个替身宿主:两个服务都在,effect 立即执行并记住 disposer。 */
function host() {
  const sources = table<Record<string, unknown>>();
  const lake = table<Record<string, unknown>>();
  const registries = new Map<string, unknown>([
    ['investSources', sources],
    ['investLakeVenues', lake],
  ]);
  const disposers: (() => void)[] = [];
  const ctx: CtxLike = {
    inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => registries.get(key),
        effect: (callback: () => (() => void) | void) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
    effect: (callback: () => (() => void) | void) => {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };
  return { ctx, sources, lake, disposers };
}

describe('apply', () => {
  it('名字是包名', () => {
    expect(name).toBe('dsh-invest-provider-tencent-finance');
  });

  it('注册 tencent / equity / stock,并登记行情湖驱动', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, sources, lake } = host();
    apply(ctx);

    expect(sources.entries).toHaveLength(1);
    const entry = sources.entries[0] as {
      descriptor: { id: string; label: { zh: string; en: string }; assetClass?: string; marketType?: string; order?: number };
      venue?: { id?: string; timeframes?: readonly string[] };
    };
    expect(entry.descriptor).toMatchObject({
      id: 'tencent',
      label: { zh: '腾讯行情', en: 'Tencent Finance' },
      assetClass: 'equity',
      marketType: 'stock',
      order: 10,
    });
    expect(entry.venue?.id).toBe('tencent');
    expect(entry.venue?.timeframes).toContain('D');

    expect(lake.entries).toHaveLength(1);
  });

  it('湖驱动工厂真的能造出 tencent/stock 驱动', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, lake } = host();
    apply(ctx);
    const driver = (lake.entries[0] as unknown as (http: unknown) => {
      id: string;
      marketTypes: readonly string[];
      kinds: readonly string[];
    })(async () => ({ status: 200, body: {} }));
    expect(driver.id).toBe('tencent');
    expect(driver.marketTypes).toEqual(['stock']);
    expect(driver.kinds).toEqual(['trade']);
  });

  it('两个服务的注册都随卸载撤销', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, sources, lake, disposers } = host();
    apply(ctx);
    for (const dispose of disposers) dispose();
    expect(sources.entries).toEqual([]);
    expect(lake.entries).toEqual([]);
  });

  it('服务缺席时只告警,不抛', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    apply({ inject: (_deps, fn) => fn({ get: () => undefined }) });
    expect(warn).toHaveBeenCalled();
  });
});
