import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册免 Key 和官方 dataset，撤销后清空', () => {
    const datasets: DatasetProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideDatasets(batch: readonly DatasetProvider[]) {
          datasets.push(...batch);
          return () => { datasets.splice(0, datasets.length); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-ths');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual(expect.arrayContaining(['ths:hot-list', 'ths:northbound', 'ths:limit-up', 'ths:hot-reason', 'ths:lockup', 'ths:api-search']));
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
  });

  it('自荐首页涨停榜，撤销后清空', () => {
    const bindings: Array<{ scene: string; sceneVersion: number; source: string }> = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideDatasets() { return () => {}; },
        provideSceneBinding(binding: { scene: string; sceneVersion: number; source: string }) {
          bindings.push(binding);
          return () => { bindings.splice(bindings.indexOf(binding), 1); };
        },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);
    expect(bindings.filter(b => !b.source.startsWith('ths:api-'))).toHaveLength(4);
    expect(bindings.some((one) => one.scene === 'market:a-share-lockup'
      && (one as { source?: string }).source === 'ths:lockup')).toBe(true);
    for (const scene of [
      'home:ranking:eastmoney.a-share-limit-up',
      'home:limit-up',
      'market:a-share-limit-up',
    ]) {
      const binding = bindings.find((one) => one.scene === scene && one.source === 'ths:limit-up');
      expect(binding).toMatchObject({ scene, sceneVersion: 1, source: 'ths:limit-up' });
      expect(typeof (binding as { adapt?: unknown } | undefined)?.adapt).toBe('function');
    }
    for (const dispose of disposers) dispose();
    expect(bindings).toHaveLength(0);
  });
});
