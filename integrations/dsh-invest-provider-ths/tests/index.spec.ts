import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册三个 dataset，撤销后清空', () => {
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
    expect(datasets.map((one) => one.id)).toEqual(['ths:hot-list', 'ths:northbound', 'ths:limit-up', 'ths:hot-reason']);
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
          return () => {};
        },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);
    expect(bindings).toHaveLength(2);
    expect(bindings[0]).toMatchObject({
      scene: 'home:ranking:eastmoney.a-share-limit-up',
      sceneVersion: 1,
      source: 'ths:limit-up',
    });
    // 行情页涨停池的第二家：同一份 dataset，映射成场景形状。
    expect(bindings[1]).toMatchObject({
      scene: 'market:a-share-limit-up',
      sceneVersion: 1,
      source: 'ths:limit-up',
    });
    expect(typeof (bindings[0] as { adapt?: unknown }).adapt).toBe('function');
    expect(typeof (bindings[1] as { adapt?: unknown }).adapt).toBe('function');
    for (const dispose of disposers) dispose();
    expect(bindings).toHaveLength(2);
  });
});
