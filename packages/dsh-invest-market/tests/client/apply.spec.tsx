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
function makeHost(options: {
  omitInvest?: boolean;
  omitDatasets?: boolean;
  omitLocale?: boolean;
  withDetail?: boolean;
} = {}) {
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

  const registerTab = vi.fn((_tab: unknown) => () => {});
  const registerTabFilter = vi.fn((_filter: unknown) => () => {});
  const registerTemplate = vi.fn((_template: unknown) => () => {});
  const detail = options.withDetail === true
    ? {
      open: vi.fn(async () => ({ ok: true, instanceId: 'detail:1', template: 'index' })),
      slots: { registerTab, registerTabFilter },
      templates: { register: registerTemplate },
    }
    : undefined;
  const invest = options.omitInvest === true ? undefined : {
    features: [
      ...(options.omitDatasets === true ? ['nav'] : ['nav', 'datasets']),
      ...(detail === undefined ? [] : ['instrumentDetail', 'instrumentDetailSlots']),
    ],
    data,
    nav: { register: navRegister },
    ...(detail === undefined ? {} : { instrumentDetail: detail }),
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
    registerTab,
    registerTabFilter,
    registerTemplate,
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

  it('有详情插槽时注册成分股 tab，并藏掉指数模板的核心 tab', () => {
    const host = makeHost({ withDetail: true });
    apply(host.ctx as never);
    host.runAll();

    expect(host.registerTab).toHaveBeenCalledTimes(10);
    type Tab = {
      id: string;
      templates: readonly string[];
      when: (ctx: { target: { instrumentId: string } }) => boolean;
      hide?: unknown;
      title: string | (() => string);
    };
    const all = host.registerTab.mock.calls.map((call) => call[0] as Tab);
    const tab = all.find((one) => one.id === 'market:constituents')!;
    expect(tab.templates).toEqual(['index', 'market:board']);
    expect(tab.when({ target: { instrumentId: 'tencent:sh000001' } })).toBe(true);
    expect(tab.when({ target: { instrumentId: 'eastmoney.index:000300' } })).toBe(true);
    expect(tab.when({ target: { instrumentId: 'eastmoney.board:BK0475' } })).toBe(true);
    expect(tab.when({ target: { instrumentId: 'tencent:600519' } })).toBe(false);
    expect(typeof tab.title === 'function' ? tab.title() : tab.title).toBe('Constituents');

    const sectors = all.find((one) => one.id === 'market:sectors')!;
    expect(sectors.templates).toEqual(['stock', 'etf']);
    expect(sectors.when({ target: { instrumentId: 'tencent:600519' } })).toBe(true);
    expect(sectors.when({ target: { instrumentId: 'eastmoney.sh.etf:510050' } })).toBe(true);
    expect(sectors.when({ target: { instrumentId: 'eastmoney.index:000300' } })).toBe(false);
    expect(typeof sectors.title === 'function' ? sectors.title() : sectors.title).toBe('Sectors');

    const flow = all.find((one) => one.id === 'market:fund-flow')!;
    expect(flow.templates).toEqual(['stock', 'etf']);
    expect(flow.when({ target: { instrumentId: 'tencent:600519' } })).toBe(true);
    expect(flow.when({ target: { instrumentId: 'eastmoney.index:000300' } })).toBe(false);

    const research = all.find((one) => one.id === 'market:research')!;
    expect(research.templates).toEqual(['stock']);
    expect(research.when({ target: { instrumentId: 'tencent:600519' } })).toBe(true);
    // ETF 由 templates 挡掉；when 只回答「是不是可识别的股票」。
    expect(research.when({ target: { instrumentId: 'eastmoney.sh.etf:510050' } })).toBe(true);

    const ownership = all.find((one) => one.id === 'market:ownership')!;
    expect(ownership.templates).toEqual(['stock']);
    expect(ownership.when({ target: { instrumentId: 'tencent:600519' } })).toBe(true);

    const etf = all.find((one) => one.id === 'market:etf-holdings')!;
    expect(etf.templates).toEqual(['etf']);
    expect(etf.when({ target: { instrumentId: 'eastmoney.sh.etf:510050' } })).toBe(true);
    expect(etf.when({ target: { instrumentId: 'fmp:SPY' } })).toBe(true);

    const valuation = all.find((one) => one.id === 'market:index-valuation')!;
    expect(valuation.templates).toEqual(['index']);
    expect(valuation.when({ target: { instrumentId: 'eastmoney.index:000300' } })).toBe(true);
    expect(valuation.when({ target: { instrumentId: 'tencent:600519' } })).toBe(false);

    const global = all.find((one) => one.id === 'market:global-quote')!;
    expect(global.templates).toEqual(['market:quote']);
    expect(global.when({ target: { instrumentId: 'sina-global:kospi' } })).toBe(true);

    const related = all.find((one) => one.id === 'market:related-etfs')!;
    expect(related.templates).toEqual(['index']);
    expect(related.when({ target: { instrumentId: 'eastmoney.index:000300' } })).toBe(true);
    expect(related.when({ target: { instrumentId: 'tencent:600519' } })).toBe(false);

    const options = all.find((one) => one.id === 'market:options')!;
    expect(options.templates).toEqual(['etf']);
    expect(options.when({ target: { instrumentId: 'eastmoney.sh.etf:510050' } })).toBe(true);
    expect(options.when({ target: { instrumentId: 'eastmoney.sh.etf:159915' } })).toBe(false);

    expect(host.registerTabFilter).toHaveBeenCalledTimes(1);
    const filter = host.registerTabFilter.mock.calls[0]?.[0] as {
      hide: (tab: { source: string }) => boolean;
    };
    expect(filter.hide({ source: 'core' })).toBe(true);
    expect(filter.hide({ source: 'plugin' })).toBe(false);

    expect(host.registerTemplate).toHaveBeenCalledTimes(2);
    const templateIds = host.registerTemplate.mock.calls.map((call) => (call[0] as { id: string }).id);
    expect(templateIds).toEqual(['market:board', 'market:quote']);
  });

  it('缺 locale 时仍注册页面（先用默认语言）', () => {
    const host = makeHost({ omitLocale: true });
    apply(host.ctx as never);
    host.runAll();
    expect(host.navEntries).toHaveLength(1);
    expect(host.navEntries[0]?.id).toBe('market');
  });
});
