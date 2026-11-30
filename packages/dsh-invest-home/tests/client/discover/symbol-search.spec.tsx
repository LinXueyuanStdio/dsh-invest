/**
 * 首页头部的 symbol search:宽屏弹窗、窄屏页面栈面板,以及页面对核心面板的复用。
 *
 * 断言的是分流决策与页面行为(压栈 / 退栈 / 选中),不碰真实页面栈。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import type { InvestPagesApi } from 'dsh-invest/client/service';
import { createGlobalSymbolSearch } from 'dsh-invest/client';
import { HomePage } from '../../../src/client/components/home-page.tsx';
import { createInvestHomeRegistry } from '../../../src/client/account.ts';
import { HOME_SEARCH_PAGE_KIND } from '../../../src/client/constants.ts';
import { createSymbolSearchPage } from '../../../src/client/pages/symbol-search-page.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let restoreWidth: (() => void) | undefined;
let originalFetch: typeof globalThis.fetch | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  restoreWidth?.();
  restoreWidth = undefined;
  if (originalFetch !== undefined) {
    globalThis.fetch = originalFetch;
    originalFetch = undefined;
  }
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** 改视口宽度(jsdom 的 innerWidth 默认为 1024)。 */
function setViewportWidth(width: number): void {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  restoreWidth = () => {
    if (descriptor === undefined) delete (window as { innerWidth?: number }).innerWidth;
    else Object.defineProperty(window, 'innerWidth', descriptor);
  };
}

/** 一个假 JSON 响应。 */
function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

/** 目录行(全市场 `/catalog/search` 的 wire 形状)。 */
const CATALOG = [
  { venue: 'binance', ticker: 'BTCUSDT', name: 'Bitcoin', assetClass: 'crypto' },
  { venue: 'tencent', ticker: '600519', name: '贵州茅台', assetClass: 'equity' },
];

/** 注入 `load` 时用的弹窗行(已是 SymbolRow)。 */
const SYMBOLS = [
  { ticker: 'BTCUSDT', provider: 'binance', description: 'Bitcoin', type: 'crypto' },
  { ticker: '600519', provider: 'tencent', description: '贵州茅台', type: 'stock' },
];

/** 把 fetch 换成固定目录;每个用例一个新函数,目录缓存互不串。 */
function stubCatalog(rows: readonly Record<string, unknown>[] = CATALOG): void {
  originalFetch = globalThis.fetch;
  globalThis.fetch = vi.fn(async () => jsonResponse({ rows, total: rows.length })) as unknown as typeof globalThis.fetch;
}

/** 等目录加载与一次重画落定。 */
async function settleCatalog(): Promise<void> {
  await flush();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await flush();
}

/** 一个只记录 open 的页面栈替身。 */
function fakePages(): { pages: InvestPagesApi; opened: Array<{ kind: string; params: unknown }> } {
  const opened: Array<{ kind: string; params: unknown }> = [];
  const pages = {
    register: () => () => undefined,
    open(args: { kind: string; params: unknown }) {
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

/** 挂首页(核心命名空间的 t 用 key 自证,便于断言)。 */
function renderHome(options: {
  pages?: InvestPagesApi;
  openInstrument?: (id: string) => boolean;
} = {}): Mounted {
  mounted = mount(createElement(HomePage, {
    slots: undefined,
    registry: createInvestHomeRegistry(),
    localeSource: createLocaleSource(),
    locale: 'en',
    symbolT: (key: string) => key,
    ...(options.pages === undefined ? {} : { pages: options.pages }),
    ...(options.openInstrument === undefined ? {} : { openInstrument: options.openInstrument }),
  }));
  return mounted;
}

/** 点搜索触发按钮。 */
async function clickSearch(view: Mounted): Promise<void> {
  const button = view.query('[data-testid="home-search-trigger"]');
  expect(button).not.toBeNull();
  await flush(() => { (button as HTMLElement).click(); });
}

/** 弹窗(核心 symbol search 的卡片)。 */
function symbolCard(): HTMLElement | null {
  return document.querySelector('.dsh-invest-symbol-search-card[role="dialog"]');
}

describe('头部搜索的分流', () => {
  it('宽屏:开核心 symbol search 弹窗,展示目录行并提交 venue:ticker', async () => {
    setViewportWidth(1440);
    stubCatalog();
    const openInstrument = vi.fn(() => true);
    const { pages, opened } = fakePages();
    const view = renderHome({ pages, openInstrument });
    await flush();

    await clickSearch(view);
    await settleCatalog();
    expect(opened).toEqual([]);
    expect(symbolCard()).not.toBeNull();
    const row = [...document.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-row')]
      .find((node) => node.textContent?.includes('600519'));
    expect(row).toBeDefined();
    await flush(() => { row!.click(); });
    expect(openInstrument).toHaveBeenCalledWith('tencent:600519');
    expect(symbolCard()).toBeNull();
  });

  it('窄屏:压 home-search 页面,不开弹窗', async () => {
    setViewportWidth(390);
    const { pages, opened } = fakePages();
    const view = renderHome({ pages });
    await flush();
    await clickSearch(view);
    expect(opened).toEqual([{ kind: HOME_SEARCH_PAGE_KIND, params: {} }]);
    expect(symbolCard()).toBeNull();
  });

  it('没有页面栈时窄屏也退回 symbol search 弹窗', async () => {
    setViewportWidth(390);
    stubCatalog();
    const view = renderHome();
    await flush();
    await clickSearch(view);
    await settleCatalog();
    expect(symbolCard()).not.toBeNull();
  });
});

describe('home-search 页面复用 symbol search 面板', () => {
  it('面板嵌在宿主里、没有弹窗外壳、选中后打开详情并退栈', async () => {
    const back = vi.fn();
    const openInstrument = vi.fn(() => true);
    const Page = createSymbolSearchPage({
      openInstrument,
      create: (options) => createGlobalSymbolSearch({ ...options, load: async () => ({ rows: SYMBOLS }) }),
    });
    mounted = mount(createElement(Page, {
      params: {},
      back,
      t: (key: string) => key,
      locale: 'en',
    }));
    await settleCatalog();
    const host = mounted.query('.dsh-invest-home-symbol-search-page-host');
    expect(host).not.toBeNull();
    expect(host?.querySelector('.dsh-invest-symbol-search-layer.is-panel')).not.toBeNull();
    expect(document.querySelector('.dsh-invest-symbol-search-head')).toBeNull();
    expect(symbolCard()).toBeNull();

    // Esc 归页面栈;面板自己不关(没有 document 级监听)。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(back).not.toHaveBeenCalled();
    expect(host?.querySelector('.dsh-invest-symbol-search-layer')).not.toBeNull();

    const row = [...(host?.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-row') ?? [])]
      .find((node) => node.textContent?.includes('600519'));
    expect(row).toBeDefined();
    await flush(() => { row!.click(); });
    expect(openInstrument).toHaveBeenCalledWith('tencent:600519');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('触屏不自动聚焦输入框(避免弹键盘)', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      const Page = createSymbolSearchPage({
        openInstrument: () => true,
        create: (options) => createGlobalSymbolSearch({ ...options, load: async () => ({ rows: SYMBOLS }) }),
      });
      mounted = mount(createElement(Page, { params: {}, back: () => undefined, t: (key: string) => key, locale: 'en' }));
      await settleCatalog();
      expect(document.activeElement).not.toBe(document.querySelector('.dsh-invest-symbol-search-input'));
    } finally {
      window.matchMedia = original;
    }
  });
});
