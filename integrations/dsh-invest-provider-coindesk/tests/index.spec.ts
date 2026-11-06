/**
 * 宿主入口:名字、注入的服务名、注册的 provider。
 *
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailProvider } from 'dsh-invest';
import { apply, name } from '../src/index.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 一个只记账的详情注册表。 */
function table() {
  const entries: DetailProvider[] = [];
  return {
    entries,
    register(entry: DetailProvider) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

describe('apply', () => {
  it('名字是包名', () => {
    expect(name).toBe('dsh-invest-provider-coindesk');
  });

  it('只注入 investDetails,并注册 coindesk:news', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registry = table();
    const injected: Array<{ services: readonly string[]; callback?: (one: InjectedCtxLike) => void }> = [];
    const disposers: Array<() => void> = [];
    const ctx: CtxLike = {
      inject: (services, callback) => { injected.push({ services, callback }); },
      effect: (fn) => {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
    };

    apply(ctx);
    expect(injected.map((one) => one.services)).toEqual([['investDetails']]);
    injected[0]?.callback?.({ get: () => registry, effect: ctx.effect });

    expect(registry.entries).toHaveLength(1);
    expect(registry.entries[0]?.id).toBe('coindesk:news');
    expect(registry.entries[0]?.label).toEqual({ zh: 'CoinDesk', en: 'CoinDesk' });
    expect(registry.entries[0]?.priority).toBe(40);

    for (const dispose of disposers) dispose();
    expect(registry.entries).toEqual([]);
  });

  it('宿主什么都没有时也不抛(只告警)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => apply({})).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});
