import { describe, expect, it } from 'vitest';
import { apply, name } from '../src/client/index.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

interface Entry {
  readonly id: string;
  readonly create?: () => unknown;
  readonly ticker?: (current: string) => string;
  readonly timeframes?: readonly string[];
}

/** 只记账的图表 provider 注册表。 */
function chartsTable() {
  const entries: Entry[] = [];
  return {
    entries,
    register(entry: Entry) {
      if (entries.some((one) => one.id === entry.id)) throw new Error(`duplicate ${entry.id}`);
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
  it('插件名与包名一致(宿主 loader 会校验)', () => {
    expect(name).toBe('dsh-invest-provider-binance');
  });

  it('注册三个身份:现货有直连 provider,永续/测试网只有写法与周期', () => {
    const { ctx, charts } = host();
    apply(ctx);
    expect(charts.entries.map((entry) => entry.id)).toEqual([
      'binance',
      'binancefutures',
      'binance-testnet',
    ]);
    for (const entry of charts.entries) {
      expect(entry.timeframes).toContain('60');
    }
    expect(typeof charts.entries[0]?.create).toBe('function');
    expect(charts.entries[1]?.create).toBeUndefined();
  });

  it('直连 provider 工厂每次造新实例(与核心的既有约定一致)', () => {
    const { ctx, charts } = host();
    apply(ctx);
    const create = charts.entries[0]?.create;
    expect(create?.()).not.toBe(create?.());
  });

  it('卸载时撤销注册', () => {
    const { ctx, charts, disposers } = host();
    apply(ctx);
    for (const dispose of disposers) dispose();
    expect(charts.entries).toEqual([]);
  });

  it('服务面或托管缺席时只告警,不抛', () => {
    apply(host(false).ctx);
    apply({ inject: (_deps, fn) => fn({ get: () => undefined }) });
  });
});
