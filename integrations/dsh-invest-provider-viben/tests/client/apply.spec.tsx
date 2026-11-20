/**
 * 浏览器半入口:登录协议注入、两个社交 tab、字典与二次挂载守卫;
 * Trending(热榜)在 invest 服务到位后另测一条:tab 与页面栈里的整页一起注册。
 */

import { describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType } from 'react';
import { apply } from '../../src/client/index.tsx';
import { flush, mount, settle } from './helpers/kit.ts';
import type { LocaleFace } from '../../src/client/types.ts';
import type {
  InvestHomeAccountProtocol,
  InvestHomeRegistry,
  InvestHomeTabProps,
} from 'dsh-invest-home/client/service';

/** 一个宿主替身。 */
function makeHost(options: { omit?: readonly string[]; invest?: unknown } = {}) {
  const omit = new Set(options.omit ?? []);
  const services: Record<string, unknown> = {};
  const registrations: Array<{ name: string; spec: Record<string, unknown>; component: unknown }> = [];
  const accounts: InvestHomeAccountProtocol[] = [];
  const locales: Array<{ namespace: string; dicts: Record<string, Record<string, string>> }> = [];
  const cleanups: Array<() => void> = [];

  const slots = {
    inject(_name: string, fn: () => (() => void) | void) {
      const off = fn();
      return () => { if (typeof off === 'function') off(); };
    },
    register(spec: Record<string, unknown>, component: unknown) {
      const entry = { name: String(spec['name']), spec, component };
      registrations.push(entry);
      return () => {
        const at = registrations.indexOf(entry);
        if (at >= 0) registrations.splice(at, 1);
      };
    },
    entries: () => [],
  };

  let defaultTabId: string | undefined;
  const registry: InvestHomeRegistry = {
    /*
     * 首页 0.2.0 的服务面:发现页布局与搜索来源是新增字段。这份替身只验证 Viben 的
     * 登录/四个 tab,所以新面给「有形状但不做事」的实现,别让契约扩张把测试变成
     * 类型错误。
     */
    features: ['cards', 'cardDetails', 'surfaces', 'search', 'layout'],
    subscribeLayout: () => () => undefined,
    saveLayout: async () => {
      throw new Error('apply.spec 不写布局');
    },
    registerSearch: () => () => undefined,
    registerAccount(protocol) {
      accounts.push(protocol);
      return () => {
        const at = accounts.indexOf(protocol);
        if (at >= 0) accounts.splice(at, 1);
      };
    },
    account: () => accounts[0],
    accounts: () => [...accounts],
    setDefaultTab(id) {
      defaultTabId = id;
      return () => { if (defaultTabId === id) defaultTabId = undefined; };
    },
    defaultTab: () => defaultTabId,
    subscribe: () => () => undefined,
  };

  const locale: LocaleFace = {
    register(namespace, dicts) {
      locales.push({ namespace, dicts });
      return () => undefined;
    },
    bind: () => (key: string) => key,
    getSnapshot: () => ({ active: 'en' }),
    subscribe: () => () => undefined,
  };

  if (!omit.has('investHome')) services['investHome'] = registry;
  if (!omit.has('locale')) services['locale'] = locale;
  if (options.invest !== undefined) services['invest'] = options.invest;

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
  };

  return { ctx, registrations, accounts, locales, cleanups, defaultTab: () => defaultTabId };
}

describe('首页注入', () => {
  it('两个社交 tab 按 关注 / 推荐 的顺序注册到首页席位', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const tabs = host.registrations.filter((entry) => entry.name === 'dsh-invest-home.tabs');
    expect(tabs.map((entry) => entry.spec['id'])).toEqual(['following', 'recommended']);
    expect(tabs.map((entry) => entry.spec['order'])).toEqual([10, 30]);
    expect(tabs.map((entry) => (entry.spec['label'] as () => string)())).toEqual([
      'Following', 'For you',
    ]);
    expect(tabs.every((entry) => typeof entry.component === 'function')).toBe(true);
  });

  it('登录协议注入到 ctx.investHome,id 是 viben', () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(host.accounts).toHaveLength(1);
    expect(host.accounts[0]?.id).toBe('viben');
    // 匿名首屏落在「发现」,而不是只有登录引导的「关注」。
    expect(host.defaultTab()).toBe('discover');
  });

  it('注册 zh + en 字典', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const registered = host.locales.find((entry) => entry.namespace === 'dsh-invest-provider-viben');
    expect(registered?.dicts['zh']?.['tab.following']).toBe('关注');
    expect(registered?.dicts['en']?.['tab.following']).toBe('Following');
  });

  it('没有 investHome 时只少登录与 tab 的宿主,不抛错', () => {
    const host = makeHost({ omit: ['investHome'] });
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.accounts).toHaveLength(0);
    expect(host.registrations.filter((entry) => entry.name === 'dsh-invest-home.tabs')).toHaveLength(2);
  });

  it('同一页第二次挂载被挡住;卸载后可以重挂', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const before = host.registrations.length;
    apply(host.ctx as never);
    expect(host.registrations).toHaveLength(before);
    for (const dispose of [...host.cleanups].reverse()) dispose();
    apply(host.ctx as never);
    expect(host.registrations).toHaveLength(before);
  });

  it('tab 注册抛错时其余 tab 照常', () => {
    const host = makeHost();
    const original = host.ctx.slots.register;
    let calls = 0;
    host.ctx.slots.register = (spec: Record<string, unknown>, component: unknown) => {
      calls += 1;
      if (calls === 2) throw new Error('席位被占');
      return original(spec, component);
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.registrations.filter((entry) => entry.name === 'dsh-invest-home.tabs')).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it('invest 到位时:热榜 tab 与整页一起注册,「查看更多」压进页面栈', async () => {
    const pages = {
      register: vi.fn(() => () => undefined),
      open: vi.fn(() => 'page:1'),
    };
    const subscribe = vi.fn((dataset: string, _params: unknown, onData: (frame: { readonly data: unknown }) => void) => {
      onData({
        data: dataset === 'ths:hot-list'
          ? { items: [{ ticker: '002242', name: '九阳股份', rank: 1, changePct: 1.2 }] }
          : { items: [] },
      });
      return () => undefined;
    });
    const host = makeHost({
      invest: {
        data: { subscribe, refresh: vi.fn(), peek: vi.fn(), status: () => 'live' },
        pages,
      },
    });
    apply(host.ctx as never);

    const hot = host.registrations.find((entry) => entry.name === 'dsh-invest-home.tabs' && entry.spec['id'] === 'hot');
    expect(hot).toBeDefined();
    expect(pages.register).toHaveBeenCalledWith(expect.objectContaining({ kind: 'viben:hot' }));

    const view = mount(createElement(
      hot?.component as ComponentType<InvestHomeTabProps>,
      { active: true, search: '', locale: 'en' },
    ));
    await settle();
    const more = view.query('[data-testid="trending-more"]') as HTMLElement | null;
    expect(more).not.toBeNull();
    await flush(() => { more?.click(); });
    expect(pages.open).toHaveBeenCalledWith({ kind: 'viben:hot', params: {}, title: 'THS hot list' });
    view.unmount();
  });
});
