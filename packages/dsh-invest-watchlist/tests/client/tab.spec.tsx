/**
 * 右侧栏 tab 的两阶段注册、幂等、卸载与失败开放。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { apply, name } from '../../src/client/index.tsx';
import { WATCHLIST_TAB_ID, WATCHLIST_WINDOW_ID } from '../../src/client/constants.ts';
import { DICT_EN } from '../../src/client/i18nEn.ts';
import { flush, mount } from './helpers/kit.ts';
import { makeHost } from './helpers/host.ts';

vi.mock('../../src/client/components/grid-table.tsx', async () => {
  const { createElement: h } = await import('react');
  return {
    GridTable: (props: {
      rows: readonly unknown[];
      onSelect(item: unknown): void;
      onVisibleRange(ids: readonly string[]): void;
      onKeyDown?(event: unknown, item: unknown): void;
    }) => h('div', { 'data-testid': 'grid-stub' },
      h('span', null, `rows:${props.rows.length}`),
      h('button', {
        type: 'button',
        'data-testid': 'select-first',
        onClick: () => { if (props.rows[0] !== undefined) props.onSelect(props.rows[0]); },
      }, 'select'),
      h('button', {
        type: 'button',
        'data-testid': 'visible-range',
        onClick: () => props.onVisibleRange([]),
      }, 'range')),
  };
});

/** 一份文档。 */
function documentOf(items = 0) {
  return {
    schemaVersion: 2,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    groups: [{ id: 'g-default', name: '自选', parentId: null, order: 0 }],
    items: Array.from({ length: items }, (_, index) => ({
      id: `i-${index}`,
      instrumentId: `cn:${index}`,
      groupId: 'g-default',
      order: index,
      addedAt: 1,
    })),
  };
}

/** 装一个按 URL 分派的 fetch。 */
function stubFetch(items = 0) {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/quotes')) return { ok: true, status: 200, json: async () => ({ quotes: [] }) };
    if (input.includes('/watchlist')) {
      return { ok: true, status: 200, json: async () => ({ document: documentOf(items), revision: 1, source: 'file' }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

beforeEach(() => {
  document.head.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('注册', () => {
  it('导出 name;注册一次 tab 类型 + 正文 + 标题', () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(name).toBe('dsh-invest-watchlist');
    expect(host.tabs).toHaveLength(1);
    expect(host.tabs[0]).toMatchObject({ id: WATCHLIST_TAB_ID, kind: WATCHLIST_TAB_ID });
    expect(host.bodies.get(WATCHLIST_TAB_ID)).toHaveLength(1);
    expect(host.titles.get(WATCHLIST_TAB_ID)).toHaveLength(1);
  });

  it('同页第二次 apply 不重复注册', () => {
    const host = makeHost();
    apply(host.ctx as never);
    apply(host.ctx as never);
    expect(host.tabs).toHaveLength(1);
    expect(host.bodies.get(WATCHLIST_TAB_ID)).toHaveLength(1);
  });

  it('sidebrRightTabs 缺席:tab 不注册,但 apply 不抛', () => {
    const host = makeHost({ omit: ['sidebarRightTabs'] });
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(0);
  });

  it('slots 形状不符:apply 提前返回', () => {
    const host = makeHost();
    (host.ctx as { slots?: unknown }).slots = { inject: 1 };
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(0);
  });

  it('ctx.inject 不可用:apply 提前返回', () => {
    const host = makeHost();
    delete (host.ctx as { inject?: unknown }).inject;
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(0);
  });

  it('卸载后 tab/正文/标题/window/列都清掉', () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(host.windows).toHaveLength(1);
    expect(host.columns).toHaveLength(10);
    host.disposeAll();
    expect(host.tabs).toHaveLength(0);
    expect(host.bodies.get(WATCHLIST_TAB_ID)).toEqual([]);
    expect(host.titles.get(WATCHLIST_TAB_ID)).toEqual([]);
    expect(host.windows).toHaveLength(0);
    expect(host.columns).toHaveLength(0);
  });
});

describe('正文', () => {
  it('挂着时先 loading,文档到达后显示空态', async () => {
    stubFetch(0);
    const host = makeHost();
    apply(host.ctx as never);
    const Body = host.bodies.get(WATCHLIST_TAB_ID)?.[0]?.value as (props?: unknown) => unknown;
    const view = mount(createElement(Body as never, { sessionId: 's-1' }));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="watchlist-surface"]')).not.toBeNull();
    expect(view.text()).toContain('自选为空');
    view.unmount();
  });

  it('没有 locale:回退默认语言(en)', async () => {
    stubFetch(0);
    const host = makeHost({ omit: ['locale'] });
    apply(host.ctx as never);
    const Body = host.bodies.get(WATCHLIST_TAB_ID)?.[0]?.value as (props?: unknown) => unknown;
    const view = mount(createElement(Body as never, {}));
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.empty'].slice(0, 10));
    view.unmount();
  });

  it('useSession 兜底取会话 id', async () => {
    stubFetch(0);
    const host = makeHost();
    apply(host.ctx as never);
    const Body = host.bodies.get(WATCHLIST_TAB_ID)?.[0]?.value as (props?: unknown) => unknown;
    const view = mount(createElement(Body as never, {
      useSession: (selector: (snapshot: { sessionId: string }) => unknown) => selector({ sessionId: 's-hook' }),
    }));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="watchlist-surface"]')).not.toBeNull();
    view.unmount();
  });

  it('工作区来自会话列表:请求带 x-dsh-invest-workspace', async () => {
    /*
     * 真实宿主的 `useSession` snapshot 没有 session.header,cwd 只在不 `useSessions`
     * 的 byId 里。少这个头,Host 会退回 process.cwd()(桌面端是 home),读到空的
     * 那份自选 —— 面板「数据不加载」就是这么来的。
     */
    const fetch = stubFetch(0);
    const host = makeHost();
    apply(host.ctx as never);
    const Body = host.bodies.get(WATCHLIST_TAB_ID)?.[0]?.value as (props?: unknown) => unknown;
    const view = mount(createElement(Body as never, {
      sessionId: 's-1',
      useSession: (selector: (snapshot: { sessionId: string }) => unknown) => selector({ sessionId: 's-1' }),
      useSessions: (selector: (snapshot: { byId: Record<string, { cwd: string }> }) => unknown) =>
        selector({ byId: { 's-1': { cwd: '/ws/a' } } }),
    }));
    await flush(async () => { await Promise.resolve(); });
    const calls = fetch.mock.calls as unknown as Array<[string, { headers?: Record<string, string> } | undefined]>;
    const read = calls.find(([url]) => url.includes('/dsh-invest/watchlist'));
    expect(read?.[1]?.headers).toMatchObject({
      'x-dsh-invest-session': 's-1',
      'x-dsh-invest-workspace': '/ws/a',
    });
    view.unmount();
  });
});

describe('其它 Cordis 能力', () => {
  it('命令与快捷键各注册一次:有 windowType 时直接开全局工作台窗口', async () => {
    const host = makeHost();
    apply(host.ctx as never);
    expect(host.commandUiCommands).toHaveLength(1);
    expect(host.commandUiCommands[0]?.['name']).toBe('watchlist');
    expect(host.commands).toHaveLength(1);
    expect(host.commands[0]?.['name']).toBe('watchlist');
    expect(host.shortcuts).toHaveLength(1);
    (host.commands[0]?.['run'] as () => void)();
    const ui = host.commandUiCommands[0] as { ui: { run(): void } };
    ui.ui.run();
    const shortcut = host.shortcuts[0] as { resolve(): { status: string; run(): void } };
    shortcut.resolve().run();
    await new Promise((resolve) => { setTimeout(resolve, 80); });

    const openWindow = (host.invest as { openWindow: { mock: { calls: unknown[][] } } }).openWindow;
    const expected = [
      [{ typeId: WATCHLIST_WINDOW_ID }, { kind: 'global', workspaceId: null, sessionId: null }],
    ];
    expect(openWindow.mock.calls).toEqual([expected[0], expected[0], expected[0]]);
    // 工作台窗口是 product surface,不依赖会话 adopt:不该再去开 tab/展开右栏。
    expect((host.services['sidebarRightTabs'] as { openTab: { mock: { calls: unknown[] } } }).openTab.mock.calls).toHaveLength(0);
    expect((host.services['layout'] as { openRightbar: { mock: { calls: unknown[] } } }).openRightbar.mock.calls).toHaveLength(0);
  });

  it('没有 windowType:命令退回 tab(先展开右侧栏)', async () => {
    const host = makeHost({ investFeatures: ['watchlist', 'linkInstrument'] });
    apply(host.ctx as never);
    (host.commands[0]?.['run'] as () => void)();
    const ui = host.commandUiCommands[0] as { ui: { run(): void } };
    ui.ui.run();
    (host.shortcuts[0] as { resolve(): { run(): void } }).resolve().run();
    await new Promise((resolve) => { setTimeout(resolve, 80); });
    expect((host.invest as { openWindow: { mock: { calls: unknown[] } } }).openWindow.mock.calls).toHaveLength(0);
    expect((host.services['sidebarRightTabs'] as { openTab: { mock: { calls: unknown[] } } }).openTab.mock.calls).toHaveLength(3);
    expect((host.services['layout'] as { openRightbar: { mock: { calls: unknown[] } } }).openRightbar.mock.calls).toHaveLength(3);
  });

  it('窗口打开抛错:退回 tab,命令不抛', async () => {
    const host = makeHost();
    (host.invest as { openWindow: () => string }).openWindow = () => { throw new Error('no layer'); };
    apply(host.ctx as never);
    expect(() => (host.commands[0]?.['run'] as () => void)()).not.toThrow();
    await new Promise((resolve) => { setTimeout(resolve, 80); });
    expect((host.services['sidebarRightTabs'] as { openTab: { mock: { calls: unknown[] } } }).openTab.mock.calls).toHaveLength(1);
  });

  it('缺少 commandUi/commands/shortcuts/notifications 不影响 tab', () => {
    const host = makeHost({ omit: ['commandUi', 'commands', 'shortcuts', 'notifications'] });
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(1);
  });

  it('configForms 缺席:不注册设置卡片,但 tab 在', () => {
    const host = makeHost({ omit: ['configForms'] });
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(1);
  });

  it('核心没有 windowType/watchlist 能力时降级', () => {
    const host = makeHost({ investFeatures: ['linkInstrument'] });
    apply(host.ctx as never);
    expect(host.windows).toHaveLength(0);
    expect(host.columns).toHaveLength(0);
    expect(host.tabs).toHaveLength(1);
  });

  it('invest 缺席:tab 照常,窗口与列缺席', () => {
    const host = makeHost({ omit: ['invest'] });
    apply(host.ctx as never);
    expect(host.tabs).toHaveLength(1);
    expect(host.windows).toHaveLength(0);
  });
});

describe('失败开放(内部注册抛错)', () => {
  it('locale.register 抛错:界面回退默认语言,不抛', () => {
    const host = makeHost();
    (host.services['locale'] as { register: () => () => void }).register = () => { throw new Error('dup'); };
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(1);
  });

  it('commands/shortcuts 注册抛错:不抛,tab 仍在', () => {
    const host = makeHost();
    (host.services['commands'] as { register: () => () => void }).register = () => { throw new Error('dup'); };
    (host.services['shortcuts'] as { register: () => () => void }).register = () => { throw new Error('dup'); };
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(1);
  });

  it('窗口类型或内建列注册抛错:其它能力照常', () => {
    const host = makeHost();
    (host.invest as { registerWindowType: () => () => void }).registerWindowType = () => { throw new Error('dup'); };
    (host.invest as { watchlist: { registerColumn: () => () => void } }).watchlist.registerColumn = () => { throw new Error('dup'); };
    expect(() => apply(host.ctx as never)).not.toThrow();
    expect(host.tabs).toHaveLength(1);
  });

  it('openTab 抛错时命令/快捷键 run 不抛', async () => {
    const host = makeHost();
    (host.services['sidebarRightTabs'] as { openTab: () => void }).openTab = () => { throw new Error('no tab'); };
    apply(host.ctx as never);
    expect(() => (host.commands[0]?.['run'] as () => void)()).not.toThrow();
    const shortcut = host.shortcuts[0] as { resolve(): { status: string; run(): void } };
    expect(() => shortcut.resolve().run()).not.toThrow();
    await new Promise((resolve) => { setTimeout(resolve, 80); });
  });

  it('设置卡片注册进 plugins.bundle.config 并能渲染', () => {
    const host = makeHost();
    apply(host.ctx as never);
    const card = host.others.get('dsh-invest-watchlist')?.[0]?.value as () => unknown;
    expect(card).toBeDefined();
    const view = mount(createElement(card as never));
    expect(view.text()).toContain('刷新间隔');
    view.unmount();
  });
});
