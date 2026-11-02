import { describe, expect, it } from 'vitest';
import { apply, name } from '../src/client/index.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

interface Entry {
  readonly id: string;
  readonly create?: () => unknown;
  readonly timeframes?: readonly string[];
}

function chartsTable() {
  const entries: Entry[] = [];
  return {
    entries,
    register(entry: Entry) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

function host(service = true) {
  const charts = chartsTable();
  const disposers: (() => void)[] = [];
  const ctx: CtxLike = {
    inject(_deps, fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => (key !== 'invest' ? undefined : service ? { charts } : {}),
        effect: (callback) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
  };
  return { ctx, charts, disposers };
}

describe('client apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-ccxt');
  });

  it('Coinbase / Hyperliquid 有直连 provider,其余只登记周期', () => {
    const { ctx, charts } = host();
    apply(ctx);
    expect(charts.entries.map((entry) => entry.id)).toEqual([
      'coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken',
    ]);
    expect(typeof charts.entries[0]?.create).toBe('function');
    expect(typeof charts.entries[1]?.create).toBe('function');
    expect(charts.entries[2]?.create).toBeUndefined();
    expect(charts.entries[0]?.timeframes).toEqual(['1', '5', '15', '60', '360', 'D']);
  });

  it('卸载时撤销注册;服务缺席只告警', () => {
    const { ctx, charts, disposers } = host();
    apply(ctx);
    for (const dispose of disposers) dispose();
    expect(charts.entries).toEqual([]);
    apply(host(false).ctx);
    apply({ inject: (_deps, fn) => fn({ get: () => undefined }) });
  });
});
