/**
 * 搜索的两个面:窄屏进页面栈、宽屏开浮层,以及搜索页面本身复用 SearchPanel。
 *
 * 断言的是分流决策与页面行为(压栈 / 退栈 / 选中后关闭),不碰宿主的真实页面栈。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import type { InvestPagesApi } from 'dsh-invest/client/service';
import { HomePage } from '../../../src/client/components/home-page.tsx';
import { createInvestHomeRegistry } from '../../../src/client/account.ts';
import { HOME_SEARCH_PAGE_KIND } from '../../../src/client/constants.ts';
import {
  createSearchHub,
  preferSearchPage,
  SEARCH_PAGE_MAX_WIDTH,
  type HomeSearchResult,
  type InvestHomeSearchProvider,
} from '../../../src/client/discover/search.ts';
import {
  SearchPanel,
  SEARCH_DEBOUNCE_MS,
} from '../../../src/client/discover/search-panel.tsx';
import { createSearchPage } from '../../../src/client/pages/search-page.tsx';
import { createLocaleSource, interpolate } from '../../../src/client/i18n.ts';
import type { LocaleFace } from '../../../src/client/types.ts';
import { DICT_EN } from '../../../src/client/i18nEn.ts';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let restoreWidth: (() => void) | undefined;

afterEach(() => {
  vi.useRealTimers();
  mounted?.unmount();
  mounted = undefined;
  restoreWidth?.();
  restoreWidth = undefined;
  document.body.innerHTML = '';
});

/** 中文翻译。 */
function zh(key: string, params?: Record<string, string | number>): string {
  return interpolate((DICT_ZH as Record<string, string>)[key] ?? key, params);
}

/** 一个绑定中文的本地字典语言面(页面文案走首页自己的字典)。 */
function zhLocaleSource(): ReturnType<typeof createLocaleSource> {
  const face: LocaleFace = {
    register: () => () => undefined,
    bind: () => (key: string, params?: Record<string, string | number>) =>
      interpolate((DICT_ZH as Record<string, string>)[key] ?? key, params),
    getSnapshot: () => ({ active: 'zh' }),
    subscribe: () => () => undefined,
  };
  const source = createLocaleSource();
  source.set(face);
  return source;
}

/** 改视口宽度(jsdom 的 innerWidth 默认为 1024)。 */
function setViewportWidth(width: number): void {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  restoreWidth = () => {
    if (descriptor === undefined) delete (window as { innerWidth?: number }).innerWidth;
    else Object.defineProperty(window, 'innerWidth', descriptor);
  };
}

/** 在 act 里推进假时钟。 */
async function advance(ms: number): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

/** 弹窗(portal 到 body)。 */
function dialog(): HTMLElement | null {
  return document.querySelector('[role="dialog"]');
}

/** combobox 输入框。 */
function combobox(): HTMLInputElement | null {
  return document.querySelector('[role="combobox"]');
}

/** 输入。 */
async function setQuery(value: string): Promise<void> {
  const input = combobox();
  expect(input).not.toBeNull();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await flush(() => {
    setter?.call(input, value);
    input!.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 一个最小 provider。 */
function providerOf(
  search: InvestHomeSearchProvider['search'],
  id = 'p',
): InvestHomeSearchProvider {
  return { id, label: () => id, search };
}

/** 一条结果。 */
function result(id: string, title: string, extra: Partial<HomeSearchResult> = {}): HomeSearchResult {
  return { id, title, open: vi.fn(), ...extra };
}

/** 一个只记录 open 的页面栈替身。 */
function fakePages(options: { throws?: boolean } = {}): {
  pages: InvestPagesApi;
  opened: Array<{ kind: string; params: unknown }>;
} {
  const opened: Array<{ kind: string; params: unknown }> = [];
  const pages = {
    register: () => () => undefined,
    open(args: { kind: string; params: unknown }) {
      if (options.throws === true) throw new Error('page kind is not registered');
      opened.push(args);
      return `page:${opened.length}`;
    },
    back: () => false,
    closeAll: () => undefined,
    top: () => undefined,
    stack: () => [],
    subscribe: () => () => undefined,
    registration: () => undefined,
    retainSeat: () => () => undefined,
    setSeat: () => undefined,
    seat: () => 'tab' as const,
    hasSeat: () => true,
  } as unknown as InvestPagesApi;
  return { pages, opened };
}

/** 挂首页。 */
function renderHome(pages?: InvestPagesApi): Mounted {
  mounted = mount(createElement(HomePage, {
    slots: undefined,
    registry: createInvestHomeRegistry(),
    localeSource: createLocaleSource(),
    locale: 'en',
    ...(pages === undefined ? {} : { pages }),
  }));
  return mounted;
}

/** 点搜索触发按钮。 */
async function clickSearch(view: Mounted): Promise<void> {
  const button = view.query('[aria-label="Search"]');
  expect(button).not.toBeNull();
  await flush(() => { (button as HTMLElement).click(); });
}

describe('搜索面的宽度分流', () => {
  it('阈值:窄于 640 走整页,宽于等于 640 走浮层', () => {
    expect(SEARCH_PAGE_MAX_WIDTH).toBe(640);
    expect(preferSearchPage(390)).toBe(true);
    expect(preferSearchPage(639)).toBe(true);
    expect(preferSearchPage(640)).toBe(false);
    expect(preferSearchPage(1440)).toBe(false);
    // 没有 window 时(0)不该判成窄屏。
    expect(preferSearchPage(0)).toBe(false);
  });

  it('窄屏点击压 home-search 页面,不开弹窗', async () => {
    setViewportWidth(390);
    const { pages, opened } = fakePages();
    const view = renderHome(pages);
    await flush();
    expect(view.text()).toContain(DICT_EN['search.placeholder']);
    await clickSearch(view);
    expect(opened).toEqual([{ kind: HOME_SEARCH_PAGE_KIND, params: {} }]);
    expect(dialog()).toBeNull();
  });

  it('宽屏点击开弹窗,不压页面', async () => {
    setViewportWidth(1440);
    const { pages, opened } = fakePages();
    renderHome(pages);
    await flush();
    await clickSearch(mounted!);
    expect(opened).toEqual([]);
    expect(dialog()).not.toBeNull();
  });

  it('页面栈不可用或 kind 未注册时退回弹窗', async () => {
    setViewportWidth(390);
    renderHome(undefined);
    await flush();
    await clickSearch(mounted!);
    expect(dialog()).not.toBeNull();

    mounted?.unmount();
    document.body.innerHTML = '';
    const { pages } = fakePages({ throws: true });
    renderHome(pages);
    await flush();
    await clickSearch(mounted!);
    expect(dialog()).not.toBeNull();
  });
});

describe('搜索页面', () => {
  /** 挂一个 home-search 页面。 */
  function renderPage(hub: ReturnType<typeof createSearchHub>): { back: ReturnType<typeof vi.fn>; view: Mounted } {
    const back = vi.fn();
    const Page = createSearchPage({ hub, localeSource: zhLocaleSource() });
    const view = mount(createElement(Page, {
      params: {},
      back,
      t: zh,
      locale: 'en',
    }));
    mounted = view;
    return { back, view };
  }

  it('选中结果后打开它并退栈;Tab 只移动焦点,不退栈', async () => {
    vi.useFakeTimers();
    const hub = createSearchHub();
    const picked = result('1', '贵州茅台');
    hub.register(providerOf(async () => [picked]));
    const { back, view } = renderPage(hub);
    await flush();

    await setQuery('茅台');
    await advance(SEARCH_DEBOUNCE_MS);
    const option = view.container.querySelector('[role="option"]') as HTMLElement | null;
    expect(option?.textContent).toContain('贵州茅台');
    await flush(() => {
      combobox()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(back).not.toHaveBeenCalled();

    await flush(() => { option!.click(); });
    expect(picked.open).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('Esc 退栈且只退一次', async () => {
    const hub = createSearchHub();
    hub.register(providerOf(async () => [result('1', 'A')]));
    const { back } = renderPage(hub);
    await flush();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await flush(() => { combobox()!.dispatchEvent(event); });
    expect(back).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('来源迟到时页面自己订阅并生效', async () => {
    vi.useFakeTimers();
    const hub = createSearchHub();
    const { view } = renderPage(hub);
    await flush();
    const search = vi.fn(async () => [result('v', '替换结果')]);
    await flush(() => { hub.register({ ...providerOf(search, 'viben'), order: 0 }); });
    await setQuery('x');
    await advance(SEARCH_DEBOUNCE_MS);
    expect(search).toHaveBeenCalledTimes(1);
    expect(view.text()).toContain('替换结果');
  });

  it('没有来源时说明不可用(不转圈)', async () => {
    const { view } = renderPage(createSearchHub());
    await flush();
    expect(view.text()).toContain(DICT_ZH['search.unavailable']);
  });
});

describe('SearchPanel 本体', () => {
  it('Tab 只在要求交还焦点时关闭(浮层语义)', async () => {
    const onDone = vi.fn();
    mounted = mount(createElement(SearchPanel, {
      open: true,
      onDone,
      closeOnTab: true,
      t: zh,
    }));
    await flush();
    await flush(() => {
      combobox()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
