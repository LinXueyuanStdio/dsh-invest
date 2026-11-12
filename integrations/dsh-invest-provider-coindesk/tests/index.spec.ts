/**
 * 宿主入口:名字、注入的服务名、注册的 provider。
 *
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailProvider } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('apply', () => {
  it('名字是包名', () => {
    expect(name).toBe('dsh-invest-provider-coindesk');
  });

  it('把 coindesk:news 注册到 invest.provideDetail', () => {
    const entries: DetailProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      invest: {
        provideDetail: (provider: DetailProvider) => {
          entries.push(provider);
          return () => {
            const index = entries.indexOf(provider);
            if (index >= 0) entries.splice(index, 1);
          };
        },
      },
      effect: (fn: () => (() => void) | void) => {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
    };

    apply(ctx as never);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe('coindesk:news');
    expect(entries[0]?.label).toEqual({ zh: 'CoinDesk', en: 'CoinDesk' });
    expect(entries[0]?.priority).toBe(40);

    for (const dispose of disposers) dispose();
    expect(entries).toEqual([]);
  });

});
