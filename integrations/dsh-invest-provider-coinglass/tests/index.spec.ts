import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, InvestHostCtx, ProviderConfigBackend, SceneBinding } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

interface Harness {
  readonly ctx: InvestHostCtx;
  readonly datasets: DatasetProvider[];
  readonly configs: ProviderConfigBackend[];
  readonly bindings: SceneBinding[];
  readonly dispose: () => void;
}

afterEach(() => { vi.unstubAllEnvs(); });

function harness(options: { readonly config?: boolean; readonly resolve?: (ref: string, root?: string) => Promise<unknown> } = {}): Harness {
  const datasets: DatasetProvider[] = [];
  const configs: ProviderConfigBackend[] = [];
  const bindings: SceneBinding[] = [];
  const disposers: Array<() => void> = [];
  const ctx = {
    logger: () => ({ warn: () => { /* 诊断在这一层不断言 */ } }),
    effect(run: () => (() => void) | void) {
      const dispose = run();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    invest: {
      ...(options.resolve ? { credentials: { resolve: options.resolve } } : {}),
      provideDatasets(batch: readonly DatasetProvider[]) {
        datasets.push(...batch);
        return () => {
          datasets.length = 0;
        };
      },
      provideSceneBinding(binding: SceneBinding) {
        bindings.push(binding);
        return () => {
          bindings.length = 0;
        };
      },
      ...(options.config === false ? {} : {
        provideProviderConfig(backend: ProviderConfigBackend) {
          configs.push(backend);
          return () => {
            configs.length = 0;
          };
        },
      }),
    },
  } as unknown as InvestHostCtx;
  return {
    ctx,
    datasets,
    configs,
    bindings,
    dispose: () => { for (const one of disposers) one(); },
  };
}

describe('apply', () => {
  it('插件名与静态依赖', () => {
    expect(name).toBe('dsh-invest-provider-coinglass');
    expect(inject).toEqual(['invest']);
  });

  it('注册 19 个 dataset，全部带 plugin 归属；撤销后清空', () => {
    const h = harness();
    apply(h.ctx);
    expect(h.datasets.map((one) => one.id)).toEqual([
      'coinglass:liquidation-history',
      'coinglass:open-interest',
      'coinglass:funding-rate',
      'coinglass:etf-flows',
      'coinglass:api',
      'coinglass:exchange-rank',
      'coinglass:pairs-markets',
      'coinglass:liquidation-coins',
      'coinglass:liquidation-exchanges',
      'coinglass:open-interest-exchanges',
      'coinglass:long-short-ratio',
      'coinglass:funding-rate-weighted',
      'coinglass:option-max-pain',
      'coinglass:option-info',
      'coinglass:basis',
      'coinglass:cgdi',
      'coinglass:cdri',
      'coinglass:coinbase-premium',
      'coinglass:exchange-balance-list',
    ]);
    for (const one of h.datasets) expect(one.plugin).toBe('dsh-invest-provider-coinglass');
    h.dispose();
    expect(h.datasets).toEqual([]);
  });

  it('注册 provider 配置后端：id=coinglass、字段引用 COINGLASS_API_KEY', () => {
    const h = harness();
    apply(h.ctx);
    expect(h.configs).toHaveLength(1);
    expect(h.configs[0]!.id).toBe('coinglass');
    expect(h.configs[0]!.fields.map((one) => one.key)).toEqual(['apiKey']);
    expect(h.configs[0]!.fields[0]!.env).toBe('COINGLASS_API_KEY');
    h.dispose();
    expect(h.configs).toEqual([]);
  });

  it('注册八个场景绑定（source → scene 一一对应），撤销后清空', () => {
    const h = harness();
    apply(h.ctx);
    expect(h.bindings).toHaveLength(8);
    expect(h.bindings.map((one) => one.scene)).toEqual([
      'market:crypto-liquidation-rank',
      'market:crypto-exchange-rank',
      'market:crypto-perp-pairs',
      'market:crypto-long-short',
      'market:crypto-etf-flows',
      'market:crypto-max-pain',
      'market:crypto-exchange-balance',
      'market:crypto-basis',
    ]);
    for (const one of h.bindings) {
      expect(one.plugin).toBe('dsh-invest-provider-coinglass');
      expect(one.sceneVersion).toBe(1);
    }
    expect(h.bindings.find((one) => one.scene === 'market:crypto-liquidation-rank')?.source)
      .toBe('coinglass:liquidation-coins');
    h.dispose();
    expect(h.bindings).toEqual([]);
  });

  it('八个绑定按当前工作区动态检查凭据，旧宿主无参调用不会误排仅有工作区 Key 的源', async () => {
    vi.stubEnv('COINGLASS_API_KEY', undefined);
    let configured = true;
    const resolve = vi.fn(async (ref: string, workspace?: string) =>
      ref === 'COINGLASS_API_KEY' && workspace === '/a' && configured ? { value: 'test' } : undefined);
    const h = harness({ resolve });
    apply(h.ctx);
    expect(h.bindings).toHaveLength(8);
    for (const binding of h.bindings) {
      const available = binding.available!;
      expect(await available()).toBe(true);
      expect(await available({})).toBe(false);
      expect(await available({ workspace: '/a' })).toBe(true);
      expect(await available({ workspace: '/b' })).toBe(false);
    }
    const available = h.bindings[0]!.available!;
    const dataset = h.datasets.find(p => p.id === h.bindings[0]!.source)!;
    const fetchJson = vi.fn(async () => ({ status: 200, body: { code: '0', data: [] } }));
    const read = (workspace: string) =>
      dataset.read({ workspace, signal: new AbortController().signal, params: {}, port: { fetchJson } });
    await expect(read('/a')).resolves.toMatchObject({ rows: [] });
    await expect(read('/b')).rejects.toMatchObject({ code: 'unconfigured' });
    expect(fetchJson).toHaveBeenCalledOnce();
    configured = false;
    expect(await available({ workspace: '/a' })).toBe(false);
    vi.stubEnv('COINGLASS_API_KEY', 'fallback');
    expect(await available({ workspace: '/b' })).toBe(true);
    h.dispose();
  });

  it('宿主没有 provider 配置面时仍注册 dataset，不抛错', () => {
    const h = harness({ config: false });
    expect(() => apply(h.ctx)).not.toThrow();
    expect(h.datasets).toHaveLength(19);
    expect(h.configs).toEqual([]);
  });
});
