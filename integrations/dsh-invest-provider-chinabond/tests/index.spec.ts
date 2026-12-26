import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册一个 dataset，撤销后清空', () => {
    const bindings: unknown[] = [];
    const datasets: DatasetProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideSceneBinding(binding: unknown) {
          bindings.push(binding);
          return () => { bindings.length = 0; };
        },
        provideDatasets(batch: readonly DatasetProvider[]) {
          datasets.push(...batch);
          return () => { datasets.splice(0, datasets.length); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-chinabond');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual(['chinabond:yield-curve']);
    expect(datasets.every((one) => one.plugin === 'dsh-invest-provider-chinabond')).toBe(true);
    expect(bindings).toEqual([{
      scene: 'market:yield-curves', sceneVersion: 1, source: datasets[0]!.id, plugin: name,
    }]);
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
    expect(bindings).toEqual([]);
  });
});
