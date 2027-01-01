import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, ProviderConfigBackend, SceneBinding, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

interface Harness {
  readonly venues: VenueManifest[][];
  readonly datasets: DatasetProvider[][];
  readonly configs: ProviderConfigBackend[];
  readonly bindings: SceneBinding[];
  readonly effects: string[];
  readonly actions: { name: string }[];
}

function harness(withDatasets = true): Harness {
  const venues: VenueManifest[][] = [];
  const bindings: SceneBinding[] = [];
  const datasets: DatasetProvider[][] = [];
  const configs: ProviderConfigBackend[] = [];
  const effects: string[] = [];
  const actions: { name: string }[] = [];
  const ctx = {
    inject(deps: readonly string[], callback: (injected: { get(name: string): unknown }) => unknown) {
      if (!deps.includes('investActions')) return undefined;
      return callback({ get: () => ({ register: (action: { name: string }) => { actions.push(action); return () => undefined; } }) });
    },
    effect(callback: () => (() => void) | void, label?: string) {
      if (label !== undefined) effects.push(label);
      const dispose = callback();
      return () => dispose?.();
    },
    invest: {
      provideSceneBinding(binding: SceneBinding) {
        bindings.push(binding);
        return () => undefined;
      },
      provideVenues(manifests: VenueManifest[]) {
        venues.push(manifests);
        return () => undefined;
      },
      ...(withDatasets
        ? {
          provideDatasets(providers: DatasetProvider[]) {
            datasets.push(providers);
            return () => undefined;
          },
        }
        : {}),
      provideProviderConfig(backend: ProviderConfigBackend) {
        configs.push(backend);
        return () => undefined;
      },
      credentials: {
        async resolve(_: string, workspace?: string) { return workspace === 'ETF' ? { value: 'test-key' } : undefined; },
        async set() { /* 测试不落盘 */ },
        async describe() { return { configured: false, writable: true }; },
      },
    },
  };
  apply(ctx as never);
  return { venues, datasets, configs, effects, actions, bindings };
}

describe('插件入口', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('注册行情、dataset 与配置后端，归属都是本包', () => {
    const h = harness();
    expect(name).toBe('dsh-invest-provider-finnhub');
    expect(inject).toEqual(['invest']);
    expect(h.venues).toHaveLength(1);
    expect(h.venues[0]!.map((one) => one.id)).toEqual(['finnhub', 'finnhub.forex', 'finnhub.crypto']);
    expect(h.venues[0]!.every((one) => one.plugin === name)).toBe(true);
    expect(h.datasets[0]!.map((one) => one.id)).toEqual(expect.arrayContaining([
      'finnhub:company-metrics',
      'finnhub:earnings-surprises',
      'finnhub:recommendation',
      'finnhub:insider-transactions',
    ]));
    expect(h.datasets[0]!.every((one) => one.plugin === name)).toBe(true);
    expect(h.configs.map((one) => one.id)).toEqual(['finnhub']);
    expect(h.effects).toEqual([
      'finnhub:venues',
      'finnhub:datasets',
      'finnhub:scene-etf-holdings',
      'dsh-invest-provider-finnhub:provider-config',
      'finnhub:actions',
    ]);
    expect(h.actions.map((one) => one.name)).toEqual(['research.finnhub.download_filing']);
  });

  it('工作区凭据可用于 ETF 绑定，数据在 scene 上保留代码和名称', async () => {
    const h = harness();
    const binding = h.bindings.find(b => b.scene === 'instrument:etf-holdings')!;
    const provider = h.datasets[0]!.find(d => d.id === binding.source)!;
    const params = { ticker: 'SPY', market: 'us' };
    expect(await binding.available?.()).toBe(true);
    expect(await binding.supports?.({ params, workspace: 'ETF' })).toBe(true);
    const data = await provider.read({
      workspace: 'ETF', params, signal: new AbortController().signal,
      port: { fetchJson: async (_, init) => {
        expect(init?.headers?.['X-Finnhub-Token']).toBe('test-key');
        return { status: 200, body: { holdings: [{ symbol: 'AAPL', name: 'Apple' }] } };
      } },
    });
    expect(binding.adapt?.(data)).toEqual({ rows: [{ code: 'AAPL', name: 'Apple' }] });
  });

  it('ETF 凭据按工作区隔离，缺失时不出站，配置变化后重新判断', async () => {
    vi.stubEnv('FINNHUB_API_KEY', undefined);
    const h = harness();
    const binding = h.bindings.find(b => b.scene === 'instrument:etf-holdings')!;
    const available: (context?: { workspace?: string }) => boolean | Promise<boolean> = binding.available!;
    expect(await available({ workspace: 'ETF' })).toBe(true);
    expect(await available({ workspace: 'empty' })).toBe(false);
    expect(await available({})).toBe(false);
    expect(await available()).toBe(true);
    const provider = h.datasets[0]!.find(d => d.id === binding.source)!;
    const fetchJson = vi.fn();
    await expect(provider.read({
      workspace: 'empty', params: { ticker: 'SPY' }, signal: new AbortController().signal, port: { fetchJson },
    })).rejects.toMatchObject({ code: 'unconfigured' });
    expect(fetchJson).not.toHaveBeenCalled();
    vi.stubEnv('FINNHUB_API_KEY', 'fallback');
    expect(await available({ workspace: 'empty' })).toBe(true);
  });

  it('宿主没有 provideDatasets 时不拖垮行情注册', () => {
    const h = harness(false);
    expect(h.venues).toHaveLength(1);
    expect(h.datasets).toEqual([]);
    expect(h.configs).toHaveLength(1);
  });
});
