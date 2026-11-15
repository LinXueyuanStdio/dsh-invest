/**
 * 一级导航组:注册表语义（排序/去重/切页）与渲染（图标下文字、当前页、两档布局）。
 *
 * 这里钉的是「插件往组里加一项就能多一个页面」这条扩展契约 —— 与宿主
 * `sidebar.panellist` 同形；具体页面内容不在这里。
 */

import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { InvestApp, InvestNav } from '../../src/client/components/invest-nav.tsx';
import {
  createInvestNav,
  type InvestNavEntry,
  type InvestNavHost,
} from '../../src/client/invest/nav.ts';
import { flush, mount } from './helpers/kit.ts';

/** 回 key 的翻译器：断言落在 key 上，不必维护一份文案。 */
const t = (key: string): string => key;

/** 造一项（不写图标时按钮里就只有文字）。 */
function entry(id: string, order?: number): InvestNavEntry {
  return {
    id,
    order,
    title: id.toUpperCase(),
    component: () => null,
  };
}

afterEach(() => {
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
      nav,
      active: 'watchlist',
      t,
      onSelect: (id: string) => { selected.push(id); },
    }));

    const buttons = [...view.queryAll('.dsh-invest-nav-item')] as HTMLElement[];
    expect(buttons.map((one) => one.getAttribute('data-nav-id'))).toEqual([
      'chart',
      'watchlist',
      'strategy',
    ]);
    expect(buttons.map((one) => one.textContent)).toEqual(['图表', '自选', '策略']);
    expect(buttons.map((one) => one.getAttribute('aria-current'))).toEqual([null, 'page', null]);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('图表');
    // 图标是按钮的第一个子节点、文字是第二个:布局靠 CSS 的上图标下文字。
    expect(buttons[0]?.children[0]?.className).toBe('dsh-invest-nav-icon');
    expect(buttons[0]?.children[1]?.className).toBe('dsh-invest-nav-label');
    expect(buttons[0]?.querySelector('svg')?.getAttribute('data-icon')).toBe('chart');

    buttons[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selected).toEqual(['strategy']);
    view.unmount();
  });

  test('插件在挂载后注册新页面：导航条立刻多一个按钮（扩展契约）', async () => {
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const view = mount(createElement(InvestNav, {
      nav,
      active: 'chart',
      t,
      onSelect: () => { /* 不见 */ },
    }));
    expect(view.queryAll('.dsh-invest-nav-item')).toHaveLength(1);

    let dispose = (): void => { /* 注册后赋值 */ };
    await flush(() => {
      dispose = nav.register({ ...entry('extra', 40), title: () => '插件页' });
    });
    expect(view.queryAll('.dsh-invest-nav-item')).toHaveLength(2);
    expect(view.query('.dsh-invest-nav-item[data-nav-id="extra"]')?.textContent).toBe('插件页');

    await flush(() => { dispose(); });
    expect(view.queryAll('.dsh-invest-nav-item')).toHaveLength(1);
    view.unmount();
  });

  test('一个条目都没有时什么都不画（精简部署/旧核心不出现空导航条）', () => {
    const nav = createInvestNav();
    const view = mount(createElement(InvestNav, { nav, active: 'chart', t, onSelect: () => { /* 不见 */ } }));
    expect(view.query('.dsh-invest-nav')).toBeNull();
    view.unmount();
  });
});

describe('InvestApp 的两档布局', () => {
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

  test('宽面板：data-layout=rail（左侧竖排）', () => {
    withWidth(900);
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const view = mount(createElement(InvestApp, {
      nav,
      active: 'chart',
      t,
      onSelect: () => { /* 不见 */ },
      children: createElement('div', null, 'page'),
    }));
    expect(view.query('.dsh-invest-app')?.getAttribute('data-layout')).toBe('rail');
    expect(view.text()).toContain('page');
    view.unmount();
  });

  test('矮面板（手机横屏）：够宽也走底部横排', () => {
    withWidth(900, 390);
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    const view = mount(createElement(InvestApp, {
      nav,
      active: 'chart',
      t,
      onSelect: () => { /* 不见 */ },
      children: createElement('div', null, 'page'),
    }));
    expect(view.query('.dsh-invest-app')?.getAttribute('data-layout')).toBe('bottom');
    view.unmount();
  });

  test('窄面板：data-layout=bottom（底部横排）；切宽度不 remount 页面', async () => {
    withWidth(390);
    const nav = createInvestNav();
    nav.register(entry('chart', 10));
    nav.register(entry('watchlist', 20));
    const view = mount(createElement(InvestApp, {
      nav,
      active: 'chart',
      t,
      onSelect: () => { /* 不见 */ },
      children: createElement('div', { 'data-testid': 'page-node' }, 'page'),
    }));
    expect(view.query('.dsh-invest-app')?.getAttribute('data-layout')).toBe('bottom');
    const page = view.query('[data-testid="page-node"]');

    // 宽度变了只需要改属性：同一份 DOM，不重挂页面（不丢输入/焦点/图表）。
    withWidth(900);
    await flush(() => {
      const app = view.query('.dsh-invest-app') as HTMLElement;
      app.dispatchEvent(new Event('resize'));
    });
    // jsdom 没有 ResizeObserver，宽度不会自己重测；这里只钉「页面节点没换」。
    expect(view.query('[data-testid="page-node"]')).toBe(page);
    view.unmount();
  });
});
