import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册一个 dataset，撤销后清空', () => {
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

    expect(name).toBe('dsh-invest-provider-sina');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual([
      'sina:global',
      'sina:hk',
      'sina:us',
      'sina:world-indices',
      'sina:futures',
      'sina:metals',
      'sina:convertibles',
      'sina:index-constituents',
      'sina:option-chain',
    ]);
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
  });
});

describe('apply 场景自荐', () => {
  it('核心有 provideSceneBinding 时绑定 market:global', () => {
    const bindings: Array<{ scene: string; sceneVersion: number; source: string; plugin: string }> = [];
    const ctx = {
      effect(run: () => (() => void) | void) { run(); },
      invest: {
        provideDatasets() { return () => {}; },
        provideSceneBinding(binding: { scene: string; sceneVersion: number; source: string; plugin: string }) {
          bindings.push(binding);
          return () => {};
        },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);
    expect(bindings).toEqual([{
      scene: 'market:global',
      sceneVersion: 1,
      source: 'sina:global',
      plugin: name,
    }]);
  });
});
