import { describe, expect, it, vi } from 'vitest';
import type { ClientCtx, InvestNavEntry, PageRegistration } from 'dsh-invest/client/service';
import { apply, name } from '../../src/client/index.tsx';
import { WORLD_NAV_ID, WORLD_NAV_ORDER, WORLD_PAGE_KIND } from '../../src/shared/world.ts';
import { worldData } from './helpers/world-data.ts';
import { colorSchemeService } from './helpers/core-client.ts';

interface FakeServices {
  locale?: unknown;
  uiWorkspace?: unknown;
  invest?: unknown;
}

function fakeCtx(services: FakeServices): { ctx: ClientCtx; cleanups: Array<() => void>; disposeInjects: Array<() => void> } {
  const cleanups: Array<() => void> = [];
  const disposeInjects: Array<() => void> = [];
  const ctx = {
    effect(fn: () => (() => void) | void) {
      const cleanup = fn();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    },
    inject(deps: readonly string[], fn: (injected: { get(name: string): unknown }) => (() => void) | void) {
      const returned = fn({ get: (key) => (services as Record<string, unknown>)[key] });
      if (typeof returned === 'function') disposeInjects.push(returned);
      return { dispose() { if (typeof returned === 'function') returned(); } };
    },
  } as unknown as ClientCtx;
  return { ctx, cleanups, disposeInjects };
}

function localeFace(active: 'zh' | 'en') {
  const dictionaries = new Map<string, Record<string, Record<string, string>>>();
  return {
    register(namespace: string, dicts: Record<string, Record<string, string>>) {
      dictionaries.set(namespace, dicts);
      return () => { dictionaries.delete(namespace); };
    },
    bind(namespace: string) {
      return (key: string, params?: Record<string, string | number>): string => {
        const template = dictionaries.get(namespace)?.[active]?.[key] ?? key;
        return template.replace(/\{(\w+)\}/g, (_match, keyName: string) =>
          (params !== undefined && Object.hasOwn(params, keyName) ? String(params[keyName]) : `{${keyName}}`));
      };
    },
    getSnapshot: () => ({ active, revision: 1 }),
    subscribe: () => () => {},
  };
}

describe('client apply', () => {
  it('注册「世界」一级导航与 world:focus 页面；语言面到位后标题跟随', () => {
    const navEntries: InvestNavEntry[] = [];
    const pageRegs: Array<PageRegistration<unknown>> = [];
    const data = worldData();
    const services = {
      locale: localeFace('zh'),
      uiWorkspace: { startSession: vi.fn() },
      invest: {
        version: 'test',
        colorScheme: colorSchemeService,
        features: ['nav', 'datasets', 'pages'],
        data: data.api,
        nav: {
          register(entry: InvestNavEntry) {
            navEntries.push(entry);
            return () => { navEntries.splice(navEntries.indexOf(entry), 1); };
          },
        },
        pages: {
          register(reg: PageRegistration<unknown>) {
            pageRegs.push(reg);
            return () => { pageRegs.splice(pageRegs.indexOf(reg), 1); };
          },
        },
      },
    };
    const { ctx, cleanups } = fakeCtx(services);
    apply(ctx);
    expect(name).toBe('dsh-invest-app-world');
    expect(navEntries).toHaveLength(1);
    expect(pageRegs).toHaveLength(1);
    const nav = navEntries[0]!;
    expect(nav.id).toBe(WORLD_NAV_ID);
    expect(nav.order).toBe(WORLD_NAV_ORDER);
    expect(nav.title).toBeTypeOf('function');
    expect((nav.title as () => string)()).toBe('世界');
    expect((nav.description as () => string)()).toContain('发展指标');
    expect(nav.icon?.(18, false)).toBeTruthy();
    expect(nav.component).toBeTypeOf('function');
    expect(pageRegs[0]!.kind).toBe(WORLD_PAGE_KIND);
    expect(pageRegs[0]!.title?.({ country: 'CHN' }, { locale: 'zh' } as never)).toBe('世界 · CHN');

    const navElement = nav.component!({ t: () => '', locale: 'zh', seat: 'tab', workspace: '/workspace/demo' } as never);
    const surfaceProps = (navElement as { props: { askAi?: (prompt: string) => boolean } }).props;
    expect(surfaceProps).toHaveProperty('colorScheme', colorSchemeService);
    const pageElement = pageRegs[0]!.component({ params: { country: 'CHN' } } as never);
    expect(pageElement).toHaveProperty('props.colorScheme', colorSchemeService);
    expect(surfaceProps.askAi?.('hello')).toBe(true);
    expect(services.uiWorkspace.startSession).toHaveBeenCalledWith('/workspace/demo', { prompt: 'hello', whenDraftExists: 'append' });

    for (const cleanup of cleanups) cleanup();
    expect(navEntries).toHaveLength(0);
    expect(pageRegs).toHaveLength(0);
  });

  it('没有 invest 或 data 时不注册，也不抛', () => {
    const { ctx } = fakeCtx({ locale: localeFace('en'), uiWorkspace: { startSession: vi.fn() } });
    expect(() => apply(ctx)).not.toThrow();
    const register = vi.fn();
    for (const partial of [
      { features: ['nav'], data: worldData().api },
      { features: ['nav', 'datasets'], data: { scene: {} } },
    ]) {
      const injected = fakeCtx({ invest: { ...partial, nav: { register } } });
      apply(injected.ctx);
      injected.cleanups.forEach(cleanup => cleanup());
    }
    expect(register).not.toHaveBeenCalled();
  });
});
