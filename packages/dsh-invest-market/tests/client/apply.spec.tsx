/**
 * 浏览器半入口：服务到达时序、导航页注册、语言注册与清理。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestDataApi, InvestNavEntry } from 'dsh-invest/client/service';
import { apply, MARKET_NAV_ID, name } from '../../src/client/index.tsx';
import type { LocaleFace } from '../../src/client/types.ts';

afterEach(() => {
  document.head.innerHTML = '';
});

/** 一个可手动执行注入回调的宿主替身。 */
function makeHost(options: { omitInvest?: boolean; omitDatasets?: boolean; omitLocale?: boolean } = {}) {
  const navEntries: InvestNavEntry[] = [];
  const localeRegistrations: Array<{ namespace: string; dicts: Record<string, Record<string, string>> }> = [];
  const injections: Array<{ deps: readonly string[]; run: () => void; disposed: boolean }> = [];
  const cleanups: Array<() => void> = [];
  const navRegister = vi.fn((entry: InvestNavEntry) => {
    navEntries.push(entry);
    return () => {
      const at = navEntries.indexOf(entry);
      if (at >= 0) navEntries.splice(at, 1);
    };
  });

  const data = {
    subscribe: () => () => {},
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;

  const locale: LocaleFace | undefined = options.omitLocale === true ? undefined : {
    register(namespace, dicts) {
      localeRegistrations.push({ namespace, dicts });
      return () => {
        const at = localeRegistrations.findIndex((one) => one.namespace === namespace);
        if (at >= 0) localeRegistrations.splice(at, 1);
      };
    },
    bind: () => (key: string) => key,
    getSnapshot: () => ({ active: 'en' }),
    subscribe: () => () => undefined,
  };

  const invest = options.omitInvest === true ? undefined : {
    features: options.omitDatasets === true ? ['nav'] : ['nav', 'datasets'],
    data,
    nav: { register: navRegister },
  };

  const services: Record<string, unknown> = {};
  if (invest !== undefined) services['invest'] = invest;
  if (locale !== undefined) services['locale'] = locale;

  const ctx = {
    effect(fn: () => (() => void) | void) {
      const off = fn();
      if (typeof off === 'function') cleanups.push(off);
    },
    inject(deps: readonly string[], fn: (injected: { get(name: string): unknown }) => (() => void) | void) {
      const item = {
        deps,
        disposed: false,
        run() {
          if (item.disposed) return;
          fn({ get: (dep: string) => services[dep] });
        },
      };
      injections.push(item);
      return {
        dispose: () => {
          item.disposed = true;
        },
      };
    },
  };

  return {
    ctx,
    navEntries,
    localeRegistrations,
    injections,
    navRegister,
    runAll() {
      for (const injection of injections) injection.run();
    },
    cleanup() {
      for (const off of cleanups.reverse()) off();
    },
  };
}

describe('apply', () => {
  it('名字与页面 id 稳定', () => {
    expect(name).toBe('dsh-invest-market');
    expect(MARKET_NAV_ID).toBe('market');
  });

  it('locale 与 invest 都到达后注册导航页与字典', () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(host.navEntries).toHaveLength(0);
    host.runAll();

    expect(host.navEntries).toHaveLength(1);
    const entry = host.navEntries[0]!;
    expect(entry.id).toBe('market');
    expect(entry.order).toBe(10);
    expect(typeof entry.component).toBe('function');
    const title = typeof entry.title === 'function' ? entry.title() : entry.title;
    expect(title).toBe('Market');
    expect(host.localeRegistrations.map((one) => one.namespace)).toEqual(['dsh-invest-market']);
    expect(document.getElementById('dsh-invest-market-styles')).not.toBeNull();
  });

  it('清理时撤销导航页与语言字典', () => {
    const host = makeHost();
    apply(host.ctx as never);
    host.runAll();
    expect(host.navEntries).toHaveLength(1);
    expect(host.localeRegistrations).toHaveLength(1);

    host.cleanup();
    expect(host.navEntries).toHaveLength(0);
    expect(host.localeRegistrations).toHaveLength(0);
  });

  it('缺 invest / 缺 datasets 时不注册页面', () => {
    for (const options of [{ omitInvest: true }, { omitDatasets: true }]) {
      const host = makeHost(options);
      apply(host.ctx as never);
      host.runAll();
      expect(host.navEntries).toHaveLength(0);
    }
  });

  it('缺 locale 时仍注册页面（先用默认语言）', () => {
    const host = makeHost({ omitLocale: true });
    apply(host.ctx as never);
    host.runAll();
    expect(host.navEntries).toHaveLength(1);
    expect(host.navEntries[0]?.id).toBe('market');
  });
});
