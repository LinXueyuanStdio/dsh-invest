import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx, ProviderConfigBackend } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

interface Harness {
  readonly ctx: InvestHostCtx;
  readonly datasets: DatasetProvider[];
  readonly configs: ProviderConfigBackend[];
  readonly dispose: () => void;
}

function harness(options: { readonly config?: boolean } = {}): Harness {
  const datasets: DatasetProvider[] = [];
  const configs: ProviderConfigBackend[] = [];
  const disposers: Array<() => void> = [];
  const ctx = {
    logger: () => ({ warn: () => { /* 诊断在这一层不断言 */ } }),
    effect(run: () => (() => void) | void) {
      const dispose = run();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    invest: {
      provideDatasets(batch: readonly DatasetProvider[]) {
        datasets.push(...batch);
        return () => {
          datasets.length = 0;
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
    dispose: () => { for (const one of disposers) one(); },
  };
}

describe('apply', () => {
  it('插件名与静态依赖', () => {
    expect(name).toBe('dsh-invest-provider-coinglass');
    expect(inject).toEqual(['invest']);
  });

  it('注册四个 dataset，全部带 plugin 归属；撤销后清空', () => {
    const h = harness();
    apply(h.ctx);
    expect(h.datasets.map((one) => one.id)).toEqual([
      'coinglass:liquidation-history',
      'coinglass:open-interest',
      'coinglass:funding-rate',
      'coinglass:etf-flows',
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

  it('宿主没有 provider 配置面时仍注册 dataset，不抛错', () => {
    const h = harness({ config: false });
    expect(() => apply(h.ctx)).not.toThrow();
    expect(h.datasets).toHaveLength(4);
    expect(h.configs).toEqual([]);
  });
});
