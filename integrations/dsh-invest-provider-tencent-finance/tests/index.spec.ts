/**
 * 宿主入口:投资源走静态 `invest`，湖/详情仍走动态注入且各自可缺席。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个替身宿主：只有 `ctx.invest` 与 `ctx.effect`（注册面已收敛到 manifest）。 */
function host() {
  const manifests: VenueManifest[] = [];
  const datasets: DatasetProvider[] = [];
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
      provideDatasets(batch: readonly DatasetProvider[]) {
        datasets.push(...batch);
        return () => { datasets.splice(0, datasets.length); };
      },
    },
  } as unknown as InvestHostCtx;
  return { ctx, manifests, datasets, disposers };
}

describe('apply', () => {
  it('名字是包名，静态注入 invest', () => {
    expect(name).toBe('dsh-invest-provider-tencent-finance');
    expect(inject).toEqual(['invest']);
  });

  it('注册 tencent 的 manifest（湖与详情都是切面）', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests, datasets, disposers } = host();
    apply(ctx);

    expect(manifests).toHaveLength(1);
    expect(datasets.map((one) => one.id)).toEqual(['tencent:index-quotes', 'tencent:turnover']);
    expect(manifests[0]!.id).toBe('tencent');
    // 客户端的前缀解析只认 /sources 的 id/aliases；`SSE:600519` 这类导入靠这段别名。
    expect(manifests[0]!.aliases).toEqual(['SSE', 'SZSE', 'BSE']);
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'detail', 'history', 'lake']);
    expect(manifests[0]!.facets.lake).toBeDefined();

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(datasets).toEqual([]);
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
    // `create()` 返回的对象是核心读市场元数据的那一层。
    expect((driver as { readonly timeframes?: readonly string[] }).timeframes).toEqual(['1d']);
  });

  it('最小 ctx 下 apply 不抛，detail 随 manifest 注册', () => {
    const manifests: VenueManifest[] = [];
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues(batch: readonly VenueManifest[]) {
          manifests.push(...batch);
          return () => {};
        },
      },
    } as unknown as InvestHostCtx;
    expect(() => apply(ctx)).not.toThrow();
    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.facets.detail).toBeDefined();
  });
});


describe('effect 失败回滚', () => {
  it('effect 在回调之后抛错时，注册被显式撤销', () => {
    let disposed = 0;
    const dispose = (): void => { disposed += 1; };
    const ctx = {
      effect(callback: () => (() => void) | void) {
        callback();
        throw new Error('effect failed');
      },
      invest: {
        provideVenue: () => dispose,
        provideVenues: () => dispose,
      },
    };
    try {
      apply(ctx as never);
    } catch {
      // 有的包让 effect 错误冒泡，有的折成告警；两种都必须先撤销注册。
    }
    expect(disposed).toBe(1);
  });
});
