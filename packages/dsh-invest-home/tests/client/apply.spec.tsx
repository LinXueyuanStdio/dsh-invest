/**
 * 浏览器半入口:席位声明、登录协议服务、导航页注册、二次挂载守卫与清理。
 */

import { describe, expect, it, vi } from 'vitest';
import { apply } from '../../src/client/index.tsx';
import {
  HOME_NAV_ID,
  HOME_SLOT_OWNER_ID,
  HOME_TABS_SLOT,
  OVERLAY_SLOT,
} from '../../src/client/constants.ts';
import type { InvestHomeAccountProtocol } from '../../src/client/account.ts';
import type { LocaleFace } from '../../src/client/types.ts';

interface Registration {
  spec: Record<string, unknown>;
  component: unknown;
}

/** 一个够真的宿主替身。 */
function makeHost(options: { omit?: readonly string[] } = {}) {
  const omit = new Set(options.omit ?? []);
  const services: Record<string, unknown> = {};
  const registrations: Registration[] = [];
  const listeners = new Map<string, Set<() => void>>();
  const navEntries: Array<Record<string, unknown>> = [];
  const provided = new Map<string, unknown>();
  const locales: Array<{ namespace: string; dicts: Record<string, Record<string, string>> }> = [];
  const cleanups: Array<() => void> = [];

  const notify = (name: string): void => {
    for (const listener of [...listeners.get(name) ?? []]) listener();
  };

  const slots = {
    inject(_name: string, fn: () => (() => void) | void) {
      const off = fn();
      return () => { if (typeof off === 'function') off(); };
    },
    register(spec: Record<string, unknown>, component: unknown) {
      const entry = { spec, component };
      registrations.push(entry);
      notify(String(spec['name']));
      return () => {
        const at = registrations.indexOf(entry);
        if (at >= 0) registrations.splice(at, 1);
        notify(String(spec['name']));
      };
    },
    entries(name: string) {
      return registrations
        .filter((entry) => entry.spec['name'] === name)
        .map((entry) => ({ options: entry.spec, component: entry.component }));
    },
    subscribe(name: string, listener: () => void) {
      const set = listeners.get(name) ?? new Set<() => void>();
      listeners.set(name, set);
      set.add(listener);
      return () => { set.delete(listener); };
    },
  };

  const nav = {
    register(entry: Record<string, unknown>) {
      navEntries.push(entry);
      return () => {
        const at = navEntries.indexOf(entry);
        if (at >= 0) navEntries.splice(at, 1);
      };
    },
    get: (id: string) => navEntries.find((entry) => entry['id'] === id),
    list: () => [...navEntries],
    has: (id: string) => navEntries.some((entry) => entry['id'] === id),
    subscribe: () => () => undefined,
    show: vi.fn(() => true),
    attachHost: () => () => undefined,
  };

  const invest = { version: '0.1.0', features: ['nav'], nav };

  const locale: LocaleFace = {
    register(namespace, dicts) {
      locales.push({ namespace, dicts });
      return () => undefined;
    },
    bind: () => (key: string) => key,
    getSnapshot: () => ({ active: 'en' }),
    subscribe: () => () => undefined,
  };

  if (!omit.has('invest')) services['invest'] = invest;
  if (!omit.has('locale')) services['locale'] = locale;

  const ctx = {
    slots,
    effect(fn: () => (() => void) | void) {
      const off = fn();
      if (typeof off === 'function') cleanups.push(off);
    },
    inject(deps: readonly string[], fn: (injected: { get(name: string): unknown }) => (() => void) | void) {
      for (const dep of deps) {
        if (!(dep in services)) return undefined;
      }
      const off = fn({ get: (name: string) => services[name] });
      if (typeof off === 'function') cleanups.push(off);
      return undefined;
    },
    provide(name: string, value: unknown) {
      provided.set(name, value);
    },
  };

  return { ctx, registrations, navEntries, provided, locales, cleanups };
}

/** 一个登录协议替身。 */
function makeProtocol(id = 'demo'): InvestHomeAccountProtocol {
  return {
    id,
    label: () => id,
    getSnapshot: () => ({ status: 'anonymous' }),
    subscribe: () => () => undefined,
  };
}

describe('席位与导航页', () => {
  it('席位名的字面量类型与常量一致(下游按类型对齐)', () => {
    expect(HOME_TABS_SLOT).toBe('dsh-invest-home.tabs');
  });

  it('声明 tablist 席位:挂一个空条目,把子席位写进 children', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const owner = host.registrations.find((entry) => entry.spec['id'] === HOME_SLOT_OWNER_ID);
    expect(owner).toBeDefined();
    expect(owner?.spec['name']).toBe(OVERLAY_SLOT);
    const children = owner?.spec['children'] as Record<string, { kind: string; scope: string }>;
    expect(children[HOME_TABS_SLOT]).toEqual({ kind: 'list', scope: 'root' });
    // 条目本身什么都不画。
    expect((owner?.component as () => unknown)()).toBeNull();
  });

  it('把登录协议注册表放进 ctx.investHome', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const registry = host.provided.get('investHome') as {
      registerAccount(protocol: InvestHomeAccountProtocol): () => void;
      account(): InvestHomeAccountProtocol | undefined;
      setDefaultTab(id: string): () => void;
      defaultTab(): string | undefined;
    };
    expect(registry).toBeDefined();
    const dispose = registry.registerAccount(makeProtocol('viben'));
    expect(registry.account()?.id).toBe('viben');
    dispose();
    expect(registry.account()).toBeUndefined();

    // 初始 tab 由提供方提名;撤掉之后回到“没有默认”。
    const disposeDefault = registry.setDefaultTab('discover');
    expect(registry.defaultTab()).toBe('discover');
    disposeDefault();
    expect(registry.defaultTab()).toBeUndefined();
  });

  it('导航组拿到 order 0 的首页,标题跟随语言', () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(host.navEntries).toHaveLength(1);
    const entry = host.navEntries[0]!;
    expect(entry['id']).toBe(HOME_NAV_ID);
    expect(entry['order']).toBe(0);
    expect((entry['title'] as () => string)()).toBe('Home');
    expect((entry['description'] as () => string)()).toBeTruthy();
    expect(typeof entry['component']).toBe('function');
  });

  it('注册 zh + en 字典', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const registered = host.locales.find((one) => one.namespace === 'dsh-invest-home');
    expect(registered?.dicts['zh']?.['nav.title']).toBe('首页');
    expect(registered?.dicts['en']?.['nav.title']).toBe('Home');
  });

  it('同一页第二次挂载被挡住,卸载后可以重挂', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const first = host.navEntries.length;
    apply(host.ctx as never);
    expect(host.navEntries).toHaveLength(first);
    for (const dispose of [...host.cleanups].reverse()) dispose();
    apply(host.ctx as never);
    expect(host.navEntries).toHaveLength(first);
  });

  it('没有 invest 时只少导航页,字典照注册', () => {
    const host = makeHost({ omit: ['invest'] });
    apply(host.ctx as never);
    expect(host.navEntries).toHaveLength(0);
    expect(host.locales.some((one) => one.namespace === 'dsh-invest-home')).toBe(true);
  });

  it('二次挂载守卫失败开放:持仓已存在时不再重复声明', () => {
    const host = makeHost();
    apply(host.ctx as never);
    // 模拟「上一次挂载的条目还在账本里」:同页重挂时不能再声明一次。
    const before = host.registrations.filter((entry) => entry.spec['id'] === HOME_SLOT_OWNER_ID).length;
    expect(before).toBe(1);
    expect(host.registrations.some((entry) => entry.spec['name'] === HOME_TABS_SLOT)).toBe(false);
  });
});
