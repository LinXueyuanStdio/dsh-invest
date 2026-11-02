import { describe, expect, it } from 'vitest';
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

function host() {
  const sources = sourceTable();
  const disposers: (() => void)[] = [];
  const ctx: CtxLike = {
    inject(_deps, fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => (key === 'investSources' ? sources : undefined),
        effect: (callback) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
  };
  return { ctx, sources, disposers };
}

/** 只测注册面:发现永不落定,避免真的 import ccxt(测试机不一定装)。 */
function applyQuiet(ctx: CtxLike): void {
  applyWith(ctx, { loadExchanges: () => new Promise(() => {}) });
}

describe('apply', () => {
  it('插件名与宿主 loader 的诊断名一致', () => {
    expect(name).toBe('dsh-invest-provider-ccxt');
  });

  it('每条默认源都注册了 venue,且 venue id 与源 id 一致', () => {
    const { ctx, sources } = host();
    applyQuiet(ctx);
    type Entry = { descriptor: { id: string; marketType?: string }; venue?: { id?: string }; stream?: { id?: string } };
    const entries = sources.entries as Entry[];
    expect(entries.map((entry) => entry.descriptor.id)).toEqual([
      'coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken',
    ]);
    for (const source of entries) {
      expect(source.venue?.id).toBe(source.descriptor.id);
    }
    // Hyperliquid 是永续,而且带 WS 推送;其余是现货。
    const hyperliquid = entries.find((entry) => entry.descriptor.id === 'hyperliquid')!;
    expect(hyperliquid.descriptor.marketType).toBe('perp');
    expect(hyperliquid.stream?.id).toBe('hyperliquid');
    expect(entries.filter((entry) => entry.descriptor.id !== 'hyperliquid')
      .every((entry) => entry.descriptor.marketType === 'spot')).toBe(true);
  });

  it('卸载时撤销注册', () => {
    const { ctx, sources, disposers } = host();
    applyQuiet(ctx);
    for (const dispose of disposers) dispose();
    expect(sources.entries).toEqual([]);
  });

  it('服务缺席时只告警,不抛', () => {
    applyQuiet({ inject: (_deps, fn) => fn({ get: () => undefined }) });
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
