/**
 * 宿主入口:投资源走静态 `invest`，湖/详情仍走动态注入且各自可缺席。
 * @module tests/index
 */

import { describe, expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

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

/** 造一个替身宿主：invest 为静态面，湖/详情走 inject。 */
function host() {
  const manifests: VenueManifest[] = [];
  const lake = table<Record<string, unknown>>();
  const details = table<Record<string, unknown>>();
  const registries = new Map<string, unknown>([
    ['investLakeVenues', lake],
    ['investDetails', details],
  ]);
  const disposers: Array<() => void> = [];
  const ctx = {
    effect(callback: () => (() => void) | void) {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
    inject(_deps: readonly string[], fn: (injected: { get(key: string): unknown; effect?: (cb: () => (() => void) | void) => unknown }) => void) {
      fn({
        get: (key: string) => registries.get(key),
        effect: (callback: () => (() => void) | void) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
  } as unknown as InvestHostCtx & CtxLike;
  return { ctx, manifests, lake, details, disposers };
}

describe('apply', () => {
  it('名字是包名，静态注入 invest', () => {
    expect(name).toBe('dsh-invest-provider-tencent-finance');
    expect(inject).toEqual(['invest']);
  });

  it('注册 tencent 的 manifest（含湖切面）与详情 provider', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests, lake, details, disposers } = host();
    apply(ctx);

    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.id).toBe('tencent');
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'history', 'lake']);
    expect(lake.entries).toHaveLength(0);
    expect(manifests[0]!.facets.lake).toBeDefined();
    expect(details.entries).toHaveLength(1);

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(lake.entries).toEqual([]);
    expect(details.entries).toEqual([]);
  });

  it('lake 切面造出 tencent/stock 驱动，caps 带交易日历', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests } = host();
    apply(ctx);
    const facet = manifests[0]!.facets.lake!;
    expect(facet.caps).toMatchObject({ markets: ['stock'], kinds: ['trade'], weightPerMinute: 60 });
    expect(facet.caps.calendars?.stock).toBeDefined();
    const created = facet.create({ fetchJson: async () => ({ status: 200, body: {} }) });
    const driver = Array.isArray(created) ? created[0]! : created;
    expect(driver.id).toBe('tencent');
    expect(driver.marketTypes).toEqual(['stock']);
    expect(driver.kinds).toEqual(['trade']);
  });

  it('湖/详情服务缺席时只告警，manifest 照常注册', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const manifests: VenueManifest[] = [];
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues(batch: readonly VenueManifest[]) {
          manifests.push(...batch);
          return () => {};
        },
      },
      inject(_deps: readonly string[], fn: (injected: { get(): unknown }) => void) {
        fn({ get: () => undefined });
      },
    } as unknown as InvestHostCtx & CtxLike;
    expect(() => apply(ctx)).not.toThrow();
    expect(manifests).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });
});
