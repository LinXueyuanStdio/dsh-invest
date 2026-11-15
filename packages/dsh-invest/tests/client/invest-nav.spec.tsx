/**
 * 一级导航组：注册表语义、长按手势、偏好合并、自定义弹层与两档布局。
 *
 * 这里钉的是「插件往组里加一项就能多一个页面」与「长按能改顺序/显隐并落库」
 * 两条契约 —— 与宿主 `sidebar.panellist` 同形；具体页面内容不在这里。
 */

import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { InvestApp, InvestNav } from '../../src/client/components/invest-nav.tsx';
import {
  createInvestNav,
  type InvestNavEntry,
  type InvestNavHost,
} from '../../src/client/invest/nav.ts';
import type { NavPreferencesApi } from '../../src/client/nav-api.ts';
import {
  NAV_PREFERENCE_SCHEMA_VERSION,
  type NavPreferenceInput,
  type NavPreferenceRow,
  type NavPreferencesDocument,
} from '../../src/shared/nav.ts';
import { flush, mount } from './helpers/kit.ts';

/** 回 key 的翻译器：断言落在 key 上，不必维护一份文案。 */
const t = (key: string): string => key;

/** 造一项（不写图标时按钮里就只有文字）。 */
function entry(id: string, order?: number, description?: string): InvestNavEntry {
  return {
    id,
    order,
    title: id.toUpperCase(),
    ...(description === undefined ? {} : { description }),
    component: () => null,
  };
}

/** 造一份 GET 响应。 */
function documentOf(pages: NavPreferenceRow[] = []): NavPreferencesDocument {
  return {
    schemaVersion: NAV_PREFERENCE_SCHEMA_VERSION,
    pages,
    updatedAt: pages.reduce((max, page) => Math.max(max, page.updatedAt), 0),
  };
}

/** 内存里的偏好客户端：记录 read/write，便于断言落库内容。 */
function fakeApi(initial: NavPreferenceRow[] = []): NavPreferencesApi & {
  readonly writes: NavPreferenceInput[][];
  reads: number;
} {
  let stored = initial;
  const writes: NavPreferenceInput[][] = [];
  return {
    writes,
    reads: 0,
    async read() {
      this.reads += 1;
      return documentOf(stored);
    },
    async write(pages) {
      writes.push(pages.map((page) => ({ ...page })));
      stored = pages.map((page, index) => ({
        id: page.id,
        position: index,
        visible: page.visible,
        updatedAt: 10,
      }));
      return documentOf(stored);
    },
  };
}

/** 导航按钮。 */
function buttons(view: ReturnType<typeof mount>): HTMLElement[] {
  return [...view.queryAll('.dsh-invest-nav-item')] as HTMLElement[];
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createInvestNav', () => {
  test('按 order 升序；平手保持注册顺序；同一份快照在变更之间是同一个数组', () => {
    const nav = createInvestNav();
    nav.register(entry('strategy', 30));
    nav.register(entry('chart', 10));
    nav.register(entry('watchlist', 20));
    nav.register(entry('extra', 20));

    expect(nav.list().map((one) => one.id)).toEqual(['chart', 'watchlist', 'extra', 'strategy']);
    expect(nav.list()).toBe(nav.list());
  });

  test('同 id 重复注册抛错；disposer 只撤自己那一项', () => {
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    expect(() => nav.register(entry('chart', 11))).toThrow();

    const dispose = nav.register(entry('watchlist', 20));
    dispose();
    dispose();
    expect(nav.list().map((one) => one.id)).toEqual(['chart']);
  });

  test('attachHost 补登记已注册页面；之后注册的也立刻登记', () => {
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const pages: string[] = [];
    const host: InvestNavHost = {
      setPage: (id) => { pages.push(id); },
      activate: () => { /* 不见 */ },
    };
    nav.attachHost(host);
    expect(pages).toEqual(['chart']);
    nav.register(entry('watchlist', 20));
    expect(pages).toEqual(['chart', 'watchlist']);
  });

  test('show 只对已注册的页面生效；没有页面壳时返回 false', () => {
    const nav = createInvestNav();
    const activated: string[] = [];
    expect(nav.show('chart')).toBe(false);

    nav.register(entry('chart', 10));
    expect(nav.show('chart')).toBe(false);

    nav.attachHost({ setPage: () => { /* 不见 */ }, activate: (id) => { activated.push(id); } });
    expect(nav.show('nope')).toBe(false);
    expect(nav.show('chart')).toBe(true);
    expect(activated).toEqual(['chart']);
  });
});

describe('InvestNav 渲染', () => {
  test('每个条目一个按钮：图标在上、文字在下，当前页带 aria-current', () => {
    const nav = createInvestNav();
    nav.register({
      id: 'chart',
      order: 10,
      title: () => '图表',
      icon: (size) => createElement('svg', { 'data-icon': 'chart', width: size }),
      component: () => null,
    });
    nav.register({ ...entry('watchlist', 20), title: () => '自选' });
    nav.register({ ...entry('strategy', 30), title: () => '策略' });

    const selected: string[] = [];
    const view = mount(createElement(InvestNav, {
      entries: nav.list(),
      active: 'watchlist',
      t,
      onSelect: (id: string) => { selected.push(id); },
    }));

    const items = buttons(view);
    expect(items.map((one) => one.getAttribute('data-nav-id'))).toEqual([
      'chart',
      'watchlist',
      'strategy',
    ]);
    expect(items.map((one) => one.textContent)).toEqual(['图表', '自选', '策略']);
    expect(items.map((one) => one.getAttribute('aria-current'))).toEqual([null, 'page', null]);
    expect(items[0]?.getAttribute('aria-label')).toBe('图表');
    // 图标是按钮的第一个子节点、文字是第二个:布局靠 CSS 的上图标下文字。
    expect(items[0]?.children[0]?.className).toBe('dsh-invest-nav-icon');
    expect(items[0]?.children[1]?.className).toBe('dsh-invest-nav-label');
    expect(items[0]?.querySelector('svg')?.getAttribute('data-icon')).toBe('chart');

    items[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selected).toEqual(['strategy']);
    view.unmount();
  });

  test('一个条目都没有时什么都不画（精简部署/旧核心不出现空导航条）', () => {
    const view = mount(createElement(InvestNav, { entries: [], active: 'chart', t, onSelect: () => { /* 不见 */ } }));
    expect(view.query('.dsh-invest-nav')).toBeNull();
    view.unmount();
  });
});

describe('长按 / 右键打开自定义弹层', () => {
  test('按住 550ms 打开；随后那次 click 不再切页', async () => {
    vi.useFakeTimers();
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const opened: HTMLElement[] = [];
    const selected: string[] = [];
    const view = mount(createElement(InvestNav, {
      entries: nav.list(),
      active: 'chart',
      t,
      onSelect: (id: string) => { selected.push(id); },
      onLongPress: (trigger: HTMLElement) => { opened.push(trigger); },
    }));
    const button = buttons(view)[0]!;

    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    await flush(() => { vi.advanceTimersByTime(700); });
    expect(opened).toHaveLength(1);
    expect(opened[0]?.getAttribute('data-nav-id')).toBe('chart');

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selected).toEqual([]);
    view.unmount();
  });

  test('短按不触发；移动超过阈值取消长按', async () => {
    vi.useFakeTimers();
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const opened = vi.fn();
    const selected: string[] = [];
    const view = mount(createElement(InvestNav, {
      entries: nav.list(),
      active: 'chart',
      t,
      onSelect: (id: string) => { selected.push(id); },
      onLongPress: opened,
    }));
    const button = buttons(view)[0]!;

    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    await flush(() => { vi.advanceTimersByTime(200); });
    button.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(opened).not.toHaveBeenCalled();
    expect(selected).toEqual(['chart']);

    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    button.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 40, clientY: 10 }));
    await flush(() => { vi.advanceTimersByTime(700); });
    expect(opened).not.toHaveBeenCalled();
    view.unmount();
  });

  test('右键与 Shift+F10 也能打开（桌面/键盘入口）', () => {
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const opened = vi.fn();
    const view = mount(createElement(InvestNav, {
      entries: nav.list(),
      active: 'chart',
      t,
      onSelect: () => { /* 不见 */ },
      onLongPress: opened,
    }));
    const button = buttons(view)[0]!;

    const context = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    button.dispatchEvent(context);
    expect(context.defaultPrevented).toBe(true);
    expect(opened).toHaveBeenCalledTimes(1);

    const key = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true });
    button.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(opened).toHaveBeenCalledTimes(2);
    view.unmount();
  });
});

describe('InvestApp：偏好合并、隐藏当前页与保存', () => {
  /** 让这次渲染量到一个固定尺寸。 */
  function withWidth(width: number, height = 800): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width,
      height,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect);
  }

  /** 造一个带三页的注册表。 */
  function threePages(): ReturnType<typeof createInvestNav> {
    const nav = createInvestNav();
    nav.register(entry('chart', 10, 'K 线图'));
    nav.register(entry('watchlist', 20, '自选表'));
    nav.register(entry('strategy', 30, '策略与运行'));
    return nav;
  }

  test('宽面板：data-layout=rail；已存顺序/显隐立即生效', async () => {
    withWidth(900);
    const api = fakeApi([
      { id: 'strategy', position: 0, visible: true, updatedAt: 1 },
      { id: 'chart', position: 1, visible: false, updatedAt: 1 },
    ]);
    const selected: string[] = [];
    const view = mount(createElement(InvestApp, {
      nav: threePages(),
      active: 'strategy',
      t,
      api,
      onSelect: (id: string) => { selected.push(id); },
      children: createElement('div', null, 'page'),
    }));
    expect(view.query('.dsh-invest-app')?.getAttribute('data-layout')).toBe('rail');
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // 策略在前；图表被隐藏；自选是新项，追加在已保存项之后但显示。
    expect(buttons(view).map((one) => one.getAttribute('data-nav-id'))).toEqual(['strategy', 'watchlist']);
    expect(selected).toEqual([]);
    view.unmount();
  });

  test('当前页被隐藏时切到第一个可见页面', async () => {
    withWidth(900);
    const api = fakeApi([{ id: 'chart', position: 0, visible: false, updatedAt: 1 }]);
    const selected: string[] = [];
    const view = mount(createElement(InvestApp, {
      nav: threePages(),
      active: 'chart',
      t,
      api,
      onSelect: (id: string) => { selected.push(id); },
      children: null,
    }));
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(selected).toEqual(['watchlist']);
    view.unmount();
  });

  test('插件在挂载后注册新页面：导航条立刻多一个按钮（扩展契约）', async () => {
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const api = fakeApi();
    const view = mount(createElement(InvestApp, {
      nav,
      active: 'chart',
      t,
      api,
      onSelect: () => { /* 不见 */ },
      children: null,
    }));
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(buttons(view)).toHaveLength(1);

    let dispose = (): void => { /* 注册后赋值 */ };
    await flush(() => {
      dispose = nav.register({ ...entry('extra', 40), title: () => '插件页' });
    });
    expect(buttons(view)).toHaveLength(2);
    expect(view.query('.dsh-invest-nav-item[data-nav-id="extra"]')?.textContent).toBe('插件页');

    await flush(() => { dispose(); });
    expect(buttons(view)).toHaveLength(1);
    view.unmount();
  });

  test('右键打开自定义弹层：卡片含说明；勾掉一页并保存，导航随之更新', async () => {
    withWidth(900);
    const api = fakeApi();
    const view = mount(createElement(InvestApp, {
      nav: threePages(),
      active: 'chart',
      t,
      api,
      onSelect: () => { /* 不见 */ },
      children: null,
    }));
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const chartButton = buttons(view)[0]!;
    chartButton.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await flush(() => { /* 打开弹层 */ });
    expect(view.query('.dsh-invest-nav-editor-sheet')).not.toBeNull();
    const rows = [...view.queryAll('.dsh-invest-nav-editor-row')] as HTMLElement[];
    expect(rows.map((row) => row.getAttribute('data-nav-id'))).toEqual(['chart', 'watchlist', 'strategy']);
    expect(rows[0]?.textContent).toContain('CHART');
    expect(rows[0]?.textContent).toContain('K 线图');

    // 勾掉图表。
    const toggle = rows[0]?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    await flush(() => { toggle.click(); });
    expect(toggle.checked).toBe(false);

    const save = view.query('.dsh-invest-nav-editor-save') as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    await flush(async () => {
      save.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.writes).toHaveLength(1);
    expect(api.writes[0]).toEqual([
      { id: 'chart', visible: false },
      { id: 'watchlist', visible: true },
      { id: 'strategy', visible: true },
    ]);
    expect(view.query('.dsh-invest-nav-editor-sheet')).toBeNull();
    expect(buttons(view).map((one) => one.getAttribute('data-nav-id'))).toEqual(['watchlist', 'strategy']);
    view.unmount();
  });

  test('宽面板 rail、矮面板 bottom、窄面板 bottom', () => {
    for (const [width, height, expected] of [
      [900, 800, 'rail'],
      [900, 390, 'bottom'],
      [390, 800, 'bottom'],
    ] as const) {
      withWidth(width, height);
      const nav = createInvestNav();
      nav.register(entry('chart', 10));
      const view = mount(createElement(InvestApp, {
        nav,
        active: 'chart',
        t,
        onSelect: () => { /* 不见 */ },
        children: createElement('div', { 'data-testid': 'page-node' }, 'page'),
      }));
      expect(view.query('.dsh-invest-app')?.getAttribute('data-layout')).toBe(expected);
      // 两档共用同一份 DOM：页面节点没有被换掉。
      expect(view.query('[data-testid="page-node"]')).not.toBeNull();
      view.unmount();
      vi.restoreAllMocks();
    }
  });
});
