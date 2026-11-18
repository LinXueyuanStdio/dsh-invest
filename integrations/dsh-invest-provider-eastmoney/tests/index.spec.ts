/** 入口：行情与详情都在同一份 manifest 里，榜单走独立的 dataset 面。 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册一份带 history/detail 的 manifest，外加四个榜单 dataset', () => {
    const manifests: VenueManifest[] = [];
    const datasets: DatasetProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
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

    expect(name).toBe('dsh-invest-provider-eastmoney');
    expect(inject).toEqual(['invest']);
    apply(ctx);

    expect(manifests).toHaveLength(1);
    const manifest = manifests[0]!;
    expect(manifest.id).toBe('eastmoney');
    expect(Object.keys(manifest.facets).sort()).toEqual(['catalog', 'detail', 'history']);
    expect(manifest.markets.length).toBeGreaterThan(0);

    const detail = manifest.facets.detail!;
    expect(detail.caps.sections).toEqual(['news', 'profile', 'depth']);
    expect(detail.priority).toBe(100);
    expect(typeof detail.news).toBe('function');
    expect(typeof detail.profile).toBe('function');
    expect(typeof detail.depth).toBe('function');

    expect(datasets.map((one) => one.id).sort()).toEqual([
      'eastmoney:capital-flow', 'eastmoney:hot-sectors', 'eastmoney:hot-stocks', 'eastmoney:limit-up',
    ]);

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(datasets).toEqual([]);
  });

  it('详情切面的 accepts 认 CN 四家 venue,不认其它 venue', () => {
    const manifests: VenueManifest[] = [];
    const ctx = {
      effect(run: () => (() => void) | void) { run(); },
      invest: {
        provideVenues(batch: readonly VenueManifest[]) {
          manifests.push(...batch);
          return () => {};
        },
        provideDatasets() { return () => {}; },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);

    const detail = manifests[0]!.facets.detail!;
    expect(detail.accepts({ venue: 'sse', symbol: '510050' })).toBe(true);
    expect(detail.accepts({ venue: 'szse', symbol: '159915' })).toBe(true);
    expect(detail.accepts({ venue: 'eastmoney', symbol: '510300' })).toBe(true);
    expect(detail.accepts({ venue: 'tencent', symbol: '600519' })).toBe(true);
    expect(detail.accepts({ venue: 'binance', symbol: '510050' })).toBe(false);
    expect(detail.accepts({ venue: 'fmp', symbol: 'AAPL' })).toBe(false);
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
        provideDatasets: () => dispose,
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
