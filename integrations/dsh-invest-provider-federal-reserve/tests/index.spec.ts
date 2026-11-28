import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册两个 dataset，撤销后清空', () => {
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

    expect(name).toBe('dsh-invest-provider-federal-reserve');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual(['fed:h15', 'fed:sofr']);
    expect(datasets.map((one) => one.plugin)).toEqual([
      'dsh-invest-provider-federal-reserve',
      'dsh-invest-provider-federal-reserve',
    ]);
    expect(datasets.map((one) => one.minIntervalMs)).toEqual([3_600_000, 3_600_000]);
    expect(datasets.map((one) => one.cacheTtlMs)).toEqual([3_600_000, 3_600_000]);
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
  });
});
