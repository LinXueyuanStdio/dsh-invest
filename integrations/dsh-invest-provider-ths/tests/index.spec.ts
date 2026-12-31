import { describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, InvestHostCtx, ProviderConfigBackend, VenueManifest } from 'dsh-invest';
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
        provideProviderConfig() { throw new Error('registry unavailable'); },
        provideDatasets(batch: readonly DatasetProvider[]) {
          datasets.push(...batch);
          return () => { datasets.splice(0, datasets.length); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-ths');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets).toHaveLength(121);
    expect(new Set(datasets.map(d => d.id)).size).toBe(121);
    expect(datasets.every(d => d.plugin === name)).toBe(true);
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
    expect(bindings.filter(b => !b.source.startsWith('ths:api-'))).toHaveLength(8);
    const timeline = bindings.find(b => b.scene === 'market:limit-timeline') as import('dsh-invest').SceneBinding;
    expect(timeline.adapt!({ date: '2026-12-30', items: [{
      ticker: '600519', name: 'A', firstSealAt: '10:01:00', lastSealAt: '11:05:00', reason: '消费',
    }] })).toMatchObject({ rows: [{ time: '10:01:00', lastSeal: '11:05:00', reason: '消费' }] });
    const reasons = bindings.find(b => b.scene === 'market:hot-reason') as import('dsh-invest').SceneBinding;
    expect(reasons.source).toBe('ths:hot-reason');
    expect(reasons.adapt!({ date: '2026-01-05', rows: [
      { ticker: '600519', name: 'A', reason: '消费', changePct: 0, close: 10 },
    ] })).toMatchObject({ date: '2026-01-05', rows: [
      { code: '600519', name: 'A', note: '消费', changePct: 0, price: 10, target: { venue: 'ths.sh.stock', ticker: '600519' } },
    ] });
    for (const scene of ['calendar:lockup', 'home:lockup']) {
      expect(bindings).toContainEqual(expect.objectContaining({ scene, source: 'ths:lockup' }));
    }
    expect(bindings.some((one) => one.scene === 'market:a-share-lockup'
      && (one as { source?: string }).source === 'ths:lockup')).toBe(true);
    for (const scene of [
      'home:ranking:eastmoney.a-share-limit-up',
      'home:limit-up',
      'market:a-share-limit-up',
      'market:limit-timeline',
    ]) {
      const binding = bindings.find((one) => one.scene === scene && one.source === 'ths:limit-up');
      expect(binding).toMatchObject({ scene, sceneVersion: 1, source: 'ths:limit-up' });
      const adapt = (binding as import('dsh-invest').SceneBinding).adapt!;
      expect(adapt({ items: [] })).toMatchObject({ rows: [] });
      for (const bad of [{ unrelated: true }, { items: 'bad' }, { items: [{}] }]) {
        expect(() => adapt(bad)).toThrow(expect.objectContaining({ code: 'upstream-error' }));
      }
    }
    for (const dispose of disposers) dispose();
    expect(bindings).toHaveLength(0);
  });
});

it('registers the secret field, six venues and only resolvable scene sources together', async () => {
  const configs: ProviderConfigBackend[] = [];
  const venues: VenueManifest[] = [];
  const datasets: DatasetProvider[] = [];
  const bindings: string[] = [];
  const disposers: Array<() => void> = [];
  const ctx = {
    effect(fn: () => () => void) { disposers.push(fn()); },
    invest: {
      provideProviderConfig(config: ProviderConfigBackend) { configs.push(config); return () => configs.pop(); },
      provideVenues(batch: VenueManifest[]) { venues.push(...batch); return () => venues.splice(0); },
      provideDatasets(batch: DatasetProvider[]) { datasets.push(...batch); return () => datasets.splice(0); },
      provideSceneBinding(binding: { source: string }) { bindings.push(binding.source); return () => bindings.pop(); },
    },
  } as unknown as InvestHostCtx;
  vi.stubEnv('HITHINK_FINANCE_API_KEY', undefined);
  try {
    apply(ctx);
    expect(configs).toMatchObject([{ id: 'ths', plugin: name, fields: [
      { key: 'apiKey', kind: 'secret', env: 'HITHINK_FINANCE_API_KEY' },
    ] }]);
    expect(venues).toHaveLength(6);
    expect(venues.every(v => v.requiresApiKey && v.plugin === name)).toBe(true);
    expect(bindings).toHaveLength(125);
    expect(bindings).toEqual(expect.arrayContaining([
      'ths:api-income-batch', 'ths:api-balance-batch', 'ths:api-cash-flow-batch',
      'ths:api-index-history-batch', 'ths:api-fund-history-batch',
    ]));
    expect(bindings.every(source => datasets.some(d => d.id === source))).toBe(true);
    const fetchJson = vi.fn();
    const search = datasets.find(d => d.id === 'ths:api-search')!;
    await expect(search.read({ params: { q: '600519' }, port: { fetchJson }, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'unconfigured' });
    expect(fetchJson).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    for (const dispose of disposers.reverse()) dispose();
  }
  expect([...configs, ...venues, ...datasets, ...bindings]).toEqual([]);
});
