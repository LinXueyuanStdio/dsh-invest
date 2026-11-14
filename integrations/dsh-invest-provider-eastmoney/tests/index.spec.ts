/** 入口：行情源走静态 invest，详情 provider 走动态注入且可缺席。 */

import { describe, expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('向 invest 注册 eastmoney 与详情 provider', () => {
    const manifests: VenueManifest[] = [];
    const details: Array<{ readonly id: string }> = [];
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
        provideDetail(provider: { readonly id: string }) {
          details.push(provider);
          return () => { details.splice(details.indexOf(provider), 1); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-eastmoney');
    expect(inject).toEqual(['invest']);
    apply(ctx);

    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.id).toBe('eastmoney');
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'history']);
    expect(details.map((one) => one.id)).toEqual(['eastmoney:stock']);

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(details).toEqual([]);
  });

  it('详情 provider 注册失败时不拖垮 manifest', () => {
    const manifests: VenueManifest[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues(batch: readonly VenueManifest[]) {
          manifests.push(...batch);
          return () => {};
        },
        provideDetail() { throw new Error('duplicate detail'); },
      },
    } as unknown as InvestHostCtx;
    expect(() => apply(ctx)).not.toThrow();
    expect(manifests).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });
});
