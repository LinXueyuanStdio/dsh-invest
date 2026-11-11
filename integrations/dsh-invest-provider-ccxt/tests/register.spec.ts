import { describe, expect, it } from 'vitest';
import type { DetailProvider, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { applyWith, name } from '../src/index.ts';
import { registerAll } from '../src/shared/register.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

/** 只记账的数据源注册表。 */
function sourceTable() {
  const entries: Record<string, unknown>[] = [];
  return {
    entries,
    register(entry: Record<string, unknown>) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

/** 只记账的详情 provider 注册表。 */
function detailTable() {
  const entries: DetailProvider[] = [];
  return {
    entries,
    register(provider: DetailProvider) {
      entries.push(provider);
      return () => {
        const index = entries.indexOf(provider);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

function host() {
  const manifests: VenueManifest[] = [];
  const sources = sourceTable();
  const details = detailTable();
  const disposers: (() => void)[] = [];
  const ctx = {
    inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => {
          if (key === 'investSources') return sources;
          if (key === 'investDetails') return details;
          return undefined;
        },
        effect: (callback) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
    effect: (callback: () => (() => void) | void) => {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx & CtxLike;
  return { ctx, manifests, sources, details, disposers };
}

/** 只测注册面:发现永不落定,避免真的 import ccxt(测试机不一定装)。 */
function applyQuiet(ctx: InvestHostCtx & CtxLike): void {
  applyWith(ctx, { loadExchanges: () => new Promise(() => {}) });
}

describe('apply', () => {
  it('插件名与宿主 loader 的诊断名一致', () => {
    expect(name).toBe('dsh-invest-provider-ccxt');
  });

  it('五条 curated 都注册为 manifest；只有 Hyperliquid 有 stream', () => {
    const { ctx, manifests } = host();
    applyQuiet(ctx);
    expect(manifests.map((entry) => entry.id)).toEqual([
      'coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken',
    ]);
    for (const manifest of manifests) {
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.history).toBeDefined();
    }
    const hyperliquid = manifests.find((entry) => entry.id === 'hyperliquid')!;
    expect(hyperliquid.marketType).toBe('perp');
    expect(hyperliquid.facets.stream).toBeDefined();
    expect(manifests.filter((entry) => entry.id !== 'hyperliquid')
      .every((entry) => entry.facets.stream === undefined && entry.marketType === 'spot')).toBe(true);
  });

  it('卸载时撤销注册', () => {
    const { ctx, manifests, sources, details, disposers } = host();
    applyQuiet(ctx);
    expect(details.entries.map((one) => one.id)).toEqual(['ccxt:depth']);
    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(sources.entries).toEqual([]);
    expect(details.entries).toEqual([]);
  });

  it('详情 provider 注册到 investDetails,id 是 ccxt:depth', () => {
    const { ctx, details } = host();
    applyQuiet(ctx);
    expect(details.entries.map((one) => one.id)).toEqual(['ccxt:depth']);
    expect(details.entries[0]?.label.zh).not.toBe('');
    expect(details.entries[0]?.label.en).not.toBe('');
    expect(details.entries[0]?.depth).toBeTypeOf('function');
  });

  it('服务缺席时只告警,不抛', () => {
    const ctx = {
      inject: (_deps: readonly string[], fn: (injected: { get(): unknown }) => void) => fn({ get: () => undefined }),
      effect: () => {},
      invest: { provideVenues: () => () => {} },
    } as unknown as InvestHostCtx & CtxLike;
    expect(() => applyQuiet(ctx)).not.toThrow();
  });

  it('investDetails 形状不认识时只告警一次,不抛', () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); };
    try {
      const ctx = {
        inject: (_deps: readonly string[], fn: (injected: { get(): unknown }) => void) => fn({ get: () => undefined }),
        effect: () => {},
        invest: { provideVenues: () => () => {} },
      } as unknown as InvestHostCtx & CtxLike;
      applyQuiet(ctx);
    } finally {
      console.warn = original;
    }
    expect(warnings.join('\n')).toContain('investDetails');
    expect(warnings.join('\n')).toContain('详情 provider');
  });

  it('一条源撞车只让那一条缺席,同批其它源照常注册', () => {
    const registered: string[] = [];
    const registry = {
      register(entry: { descriptor: { id: string } }) {
        if (entry.descriptor.id === 'bad') throw new Error('duplicate venue');
        registered.push(entry.descriptor.id);
        return () => {
          const index = registered.indexOf(entry.descriptor.id);
          if (index >= 0) registered.splice(index, 1);
        };
      },
    };
    registerAll({
      inject: (_deps, fn) => fn({ get: () => registry, effect: (callback) => callback() }),
    }, [
      { descriptor: { id: 'good', label: { zh: 'Good', en: 'Good' } } },
      { descriptor: { id: 'bad', label: { zh: 'Bad', en: 'Bad' } } },
      { descriptor: { id: 'good2', label: { zh: 'Good 2', en: 'Good 2' } } },
    ]);
    expect(registered).toEqual(['good', 'good2']);
  });
});
