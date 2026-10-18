/**
 * 自选表面:空态、筛选、选中、添加、视图弹层、更多菜单、状态行与降级。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { WatchlistSurface } from '../../src/client/components/watchlist-surface.tsx';
import { createLocaleSource, DICT_EN, interpolate } from '../../src/client/i18n.ts';
import { createWatchlistSettings } from '../../src/client/settings.ts';
import { WATCHLIST_CSS } from '../../src/client/styles.ts';
import type { WatchlistDocument } from 'dsh-invest/client/service';
import { flush, mount } from './helpers/kit.ts';

vi.mock('../../src/client/components/grid-table.tsx', async () => {
  const { createElement: h, useEffect } = await import('react');
  return {
    GridTable: (props: {
      items: readonly { id: string }[];
      columns: readonly { contribution: { id: string } }[];
      onSelect(item: { id: string }): void;
      onVisibleRange(ids: readonly string[]): void;
      selectedId: string | null;
      onContextMenu(item: { id: string }, x: number, y: number): void;
      onKeyDown(event: KeyboardEvent, item: { id: string }): void;
    }) => {
      useEffect(() => {
        props.onVisibleRange(props.items.map((one) => String((one as { instrumentId?: unknown }).instrumentId ?? one.id)));
      }, [props.items]);
      return h('div', { 'data-testid': 'grid-stub' },
      h('span', { 'data-testid': 'rows' }, String(props.items.length)),
      h('span', { 'data-testid': 'column-ids' }, props.columns.map((one) => one.contribution.id).join(',')),
      h('span', { 'data-testid': 'selected' }, props.selectedId ?? ''),
      h('button', {
        type: 'button',
        'data-testid': 'select-first',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onSelect(first); },
      }, 'select'),
      h('button', {
        type: 'button',
        'data-testid': 'visible',
        onClick: () => props.onVisibleRange(['cn:0']),
      }, 'visible'),
      h('button', {
        type: 'button',
        'data-testid': 'context',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onContextMenu(first, 10, 20); },
      }, 'context'),
      h('button', {
        type: 'button',
        'data-testid': 'key-down',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }), first); },
      }, 'key'),
      h('button', {
        type: 'button',
        'data-testid': 'key-delete',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onKeyDown(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }), first); },
      }, 'delete'),
      h('button', {
        type: 'button',
        'data-testid': 'key-context',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onKeyDown(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }), first); },
      }, 'key-context'),
      h('button', {
        type: 'button',
        'data-testid': 'key-slash',
        onClick: () => { const first = props.items[0]; if (first !== undefined) props.onKeyDown(new KeyboardEvent('keydown', { key: '/', bubbles: true }), first); },
      }, 'slash'));
    },
  };
});

/** 一份两行的文档。 */
function baseDocument(): WatchlistDocument {
  return {
    schemaVersion: 2,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    groups: [
      { id: 'g1', name: '核心', parentId: null, order: 0 },
      { id: 'g2', name: '科技', parentId: null, order: 1 },
    ],
    items: [
      { id: 'i-0', instrumentId: 'cn:0' as never, groupId: 'g1', order: 0, addedAt: 1 },
      { id: 'i-1', instrumentId: 'cn:1' as never, groupId: 'g2', order: 0, addedAt: 1 },
    ],
  };
}

/** 应用一次 ops(只实现用例需要的几种)。 */
function applyOps(doc: WatchlistDocument, ops: Array<Record<string, unknown>>): WatchlistDocument {
  let next = doc;
  for (const op of ops) {
    if (op['kind'] === 'add') {
      const items = op['items'] as Array<{ instrumentId: string; groupId: string }>;
      next = {
        ...next,
        items: [...next.items, ...items.map((one, index) => ({
          id: `new-${index}`,
          instrumentId: one.instrumentId as never,
          groupId: one.groupId,
          order: next.items.length + index,
          addedAt: 1,
        }))],
      };
    } else if (op['kind'] === 'view') {
      next = { ...next, view: op['view'] as never };
    } else if (op['kind'] === 'remove') {
      const ids = new Set(op['itemIds'] as string[]);
      next = { ...next, items: next.items.filter((one) => !ids.has(one.id)) };
    }
  }
  return { ...next, revision: next.revision + 1 };
}

/** 一次 fetch 的选项。 */
interface FetchOptions {
  /** 设置面的 activeProvider(裸代码补 venue 用)。 */
  readonly activeProvider?: string;
  /** 每条行情的覆盖字段(market/stale/providerId…)。 */
  readonly quote?: Record<string, unknown>;
  /** 按 instrumentId 覆盖字段(不同行有不同 pct 时用)。 */
  readonly quoteById?: Record<string, Record<string, unknown>>;
  /** 行情返回空数组(还没拿到行情)。 */
  readonly noQuotes?: boolean;
  /** 第一次成功之后,后续的行情请求失败(用来观察「刷新失败」那一帧)。 */
  readonly failQuoteRefresh?: boolean;
}

/** 一个按 URL 分派的 fetch。 */
function makeFetch(initial: WatchlistDocument = baseDocument(), options: FetchOptions = {}) {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  let doc = initial;
  let nextRead: { ok: boolean; status: number; json(): Promise<unknown> } | undefined;
  /** 下一次读挂住,直到 release()(用来观察「刷新中」那一帧)。 */
  let holdNext = false;
  let releaseRead: (() => void) | undefined;
  const activeProvider = options.activeProvider ?? 'binance';
  const quotePatch = options.quote ?? {};
  let quoteCalls = 0;
  const fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, ...(init?.body === undefined ? {} : { body: JSON.parse(init.body) }) });
    if (url.includes('/settings')) {
      return { ok: true, status: 200, json: async () => ({ settings: { activeProvider } }) };
    }
    if (method === 'GET' && url.includes('/watchlist') && holdNext) {
      holdNext = false;
      return new Promise((resolve) => {
        releaseRead = () => {
          resolve({ ok: true, status: 200, json: async () => ({ document: doc, revision: doc.revision, source: 'file' }) });
        };
      });
    }
    if (method === 'GET' && url.includes('/watchlist') && nextRead !== undefined) {
      const response = nextRead;
      nextRead = undefined;
      return response;
    }
    if (url.includes('/quotes')) {
      quoteCalls += 1;
      if (options.noQuotes === true) return { ok: true, status: 200, json: async () => ({ quotes: [] }) };
      if (options.failQuoteRefresh === true && quoteCalls > 1) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ code: 'quote-failed', message: '行情后端挂了' }),
        };
      }
      const ids = decodeURIComponent(url.split('ids=')[1] ?? '').split(',').filter(Boolean);
      // 一批行情默认是「刚刚」的;要观察延迟/过期就按用例把 asOf 往前推。
      const fetchedAt = Date.now();
      return {
        ok: true,
        status: 200,
        json: async () => ({
          quotes: ids.map((id) => ({
            instrumentId: id,
            code: id.split(':')[1],
            name: `名-${id}`,
            price: 10,
            prevClose: 9,
            pct: 1,
            chg: 1,
            amount: 1e8,
            turnover: 1,
            vr: 1,
            spark: [1, 2, 3],
            providerId: 'dsh-invest:feed',
            asOf: fetchedAt - 20_000,
            fetchedAt,
            stale: false,
            ...quotePatch,
            ...options.quoteById?.[id],
          })),
        }),
      };
    }
    if (method === 'PUT') {
      const body = JSON.parse(init?.body ?? '{}') as { ops?: Array<Record<string, unknown>>; document?: WatchlistDocument };
      doc = body.document ?? applyOps(doc, body.ops ?? []);
      return { ok: true, status: 200, json: async () => ({ document: doc, revision: doc.revision }) };
    }
    return { ok: true, status: 200, json: async () => ({ document: doc, revision: doc.revision, source: 'file' }) };
  });
  vi.stubGlobal('fetch', fetch);
  return {
    fetch,
    calls,
    get document() { return doc; },
    setNextRead(response: { ok: boolean; status: number; json(): Promise<unknown> }) {
      nextRead = response;
    },
    holdNextRead() { holdNext = true; },
    release() { releaseRead?.(); releaseRead = undefined; },
  };
}

/** 设置 store(300 秒刷新,避免用例里触发轮询)。 */
function settingsStore() {
  const store = createWatchlistSettings();
  store.attach({
    getSnapshot: () => ({ status: 'ready', value: { refreshSec: 300 }, writable: true }),
    subscribe: () => () => undefined,
    async set() { return undefined; },
  });
  return store;
}

/** 渲染。 */
function render(patch: Record<string, unknown> = {}) {
  const onNotify = vi.fn();
  const invest = {
    features: ['windowType', 'watchlist'],
    openWindow: vi.fn(),
    setActiveInstrument: vi.fn(),
    registerWindowType: vi.fn(),
    watchlist: {
      features: [],
      snapshot: () => ({ columns: [], rowActions: [], detailTabs: [] }),
      subscribe: () => () => undefined,
    },
  };
  const view = mount(createElement(WatchlistSurface, {
    ctx: { effect: () => undefined } as never,
    scope: { kind: 'global', workspaceId: null, sessionId: null } as never,
    visible: true,
    localeSource: createLocaleSource(),
    settings: settingsStore(),
    invest: invest as never,
    onNotify,
    ...patch,
  }));
  return { view, onNotify, invest };
}

/** 设置受控 input 的值并触发 React。 */
async function typeInto(element: Element, value: string): Promise<void> {
  await flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 设置受控 select 的值并触发 React。 */
async function choose(element: Element, value: string): Promise<void> {
  await flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** 按文本找按钮。 */
function button(view: ReturnType<typeof mount>, text: string): HTMLElement | undefined {
  return view.queryAll('button').find((one) => one.textContent === text) as HTMLElement | undefined;
}

/** 按属性找节点。 */
function part(view: ReturnType<typeof mount>, testId: string): HTMLElement | undefined {
  return (view.query(`[data-testid="${testId}"]`) ?? undefined) as HTMLElement | undefined;
}

/** 点一下。 */
async function click(target: Element | null | undefined): Promise<void> {
  await flush(() => {
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

/** 打开「更多」菜单。 */
async function openMore(view: ReturnType<typeof mount>): Promise<void> {
  await click(part(view, 'more-button'));
}

/** 「更多」菜单里的一项。 */
function menuItem(view: ReturnType<typeof mount>, action: string): HTMLElement | undefined {
  return (view.query(`[data-testid="more-menu"] [data-action="${action}"]`) ?? undefined) as HTMLElement | undefined;
}

/** 等行情:可见窗口 → 80ms 防抖 → 取一次行情 → 渲染。 */
async function settleQuotes(): Promise<void> {
  await flush(async () => { await new Promise((resolve) => { setTimeout(resolve, 140); }); });
  await flush(async () => { await Promise.resolve(); });
}

/** 状态行的文本。 */
function metaText(view: ReturnType<typeof mount>): string {
  return part(view, 'watchlist-meta')?.textContent ?? '';
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('数据态', () => {
  it('空文档:空态 + 计数 0', async () => {
    makeFetch({ ...baseDocument(), items: [] });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.empty']);
    expect(metaText(view)).toContain(interpolate(DICT_EN['surface.unique'], { n: 0 }));
    view.unmount();
  });

  it('有数据:grid 收到两行;分组计数', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('2');
    expect(view.text()).toContain('核心');
    view.unmount();
  });

  it('读取失败:错误标题 + 重试;重试成功后恢复', async () => {
    const fake = makeFetch();
    fake.setNextRead({ ok: false, status: 500, json: async () => ({ message: '磁盘坏了' }) });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.error']);
    expect(view.text()).toContain('磁盘坏了');
    await flush(async () => {
      button(view, DICT_EN['surface.retry'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(view.query('[data-testid="rows"]')).not.toBeNull();
    view.unmount();
  });

  it('source=backup 显示警告', async () => {
    const fake = makeFetch();
    fake.setNextRead({
      ok: true,
      status: 200,
      json: async () => ({ document: baseDocument(), revision: 1, source: 'backup' }),
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.sourceBackup']);
    view.unmount();
  });

  it('visible=false 时不发请求(窗口最小化)', async () => {
    const fake = makeFetch();
    const { view } = render({ visible: false });
    await flush(async () => { await Promise.resolve(); });
    expect(fake.calls.filter((call) => call.url.includes('/watchlist'))).toHaveLength(0);
    expect(view.text()).toContain(DICT_EN['surface.loading']);
    view.unmount();
  });
});

describe('顶栏', () => {
  it('只有一行控制件:搜索 / 分组下拉 / 刷新 / 列 / 更多;低频动作不在工具栏里', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const toolbar = part(view, 'watchlist-toolbar');
    expect(toolbar).not.toBeUndefined();
    expect(toolbar?.querySelector('input[type="search"]')).not.toBeNull();
    expect(part(view, 'group-select')).not.toBeUndefined();
    // 工具栏里的按钮只剩三个图标件:导入/导出/重置/在工作台打开 都收进了「更多」。
    const labels = [...(toolbar?.querySelectorAll('button') ?? [])].map((one) => one.getAttribute('aria-label'));
    expect(labels).toEqual([
      DICT_EN['chrome.refresh'],
      DICT_EN['chrome.columns'],
      DICT_EN['chrome.more'],
    ]);
    for (const key of ['chrome.import', 'chrome.export', 'chrome.reset', 'chrome.openWindow'] as const) {
      expect(view.query(`[aria-label="${DICT_EN[key]}"]`)).toBeNull();
    }
    view.unmount();
  });

  it('每个图标按钮都有 aria-label 与 title;刷新中变成 spinner 且禁用', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(part(view, 'refresh-button')?.getAttribute('aria-label')).toBe(DICT_EN['chrome.refresh']);
    expect(part(view, 'refresh-button')?.getAttribute('title')).toBe(DICT_EN['chrome.refresh']);
    expect(part(view, 'columns-button')?.getAttribute('title')).toBe(DICT_EN['chrome.columns']);
    expect(part(view, 'more-button')?.getAttribute('title')).toBe(DICT_EN['chrome.more']);
    expect(part(view, 'refresh-spinner')).toBeUndefined();
    await flush(async () => {
      part(view, 'refresh-button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(fake.calls.length).toBeGreaterThan(0);
    view.unmount();
  });

  it('刷新中:spinner + 禁用 + title 说明在刷新', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(part(view, 'refresh-spinner')).toBeUndefined();
    fake.holdNextRead();
    await click(part(view, 'refresh-button'));
    expect(part(view, 'refresh-spinner')).not.toBeUndefined();
    expect((part(view, 'refresh-button') as HTMLButtonElement).disabled).toBe(true);
    expect(part(view, 'refresh-button')?.getAttribute('title')).toBe(DICT_EN['chrome.refresh']);
    expect(part(view, 'refresh-status')?.getAttribute('role')).toBe('status');
    expect(part(view, 'refresh-status')?.textContent).toBe(DICT_EN['surface.refreshing']);
    await flush(async () => {
      fake.release();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(part(view, 'refresh-spinner')).toBeUndefined();
    expect((part(view, 'refresh-button') as HTMLButtonElement).disabled).toBe(false);
    expect(part(view, 'refresh-status')?.textContent).toBe('');
    view.unmount();
  });

  it('刷新按钮再发一次 GET', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const before = fake.calls.filter((call) => call.method === 'GET' && call.url.endsWith('/watchlist')).length;
    await flush(async () => {
      part(view, 'refresh-button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const after = fake.calls.filter((call) => call.method === 'GET' && call.url.endsWith('/watchlist')).length;
    expect(after).toBeGreaterThan(before);
    view.unmount();
  });

  it('分组下拉改变过滤;父分组在前,子分组带缩进', async () => {
    makeFetch({
      ...baseDocument(),
      groups: [
        { id: 'g1', name: '核心', parentId: null, order: 0 },
        { id: 'g1a', name: '半导体', parentId: 'g1', order: 0 },
        { id: 'g2', name: '科技', parentId: null, order: 1 },
      ],
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const select = part(view, 'group-select') as HTMLSelectElement;
    expect([...select.querySelectorAll('option')].map((one) => one.textContent))
      .toEqual([DICT_EN['group.all'], '核心', '└ 半导体', '科技']);
    await choose(select, 'g2');
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('1');
    view.unmount();
  });

  it('只有一个分组时不再画重复的「全部」行', async () => {
    makeFetch({
      ...baseDocument(),
      groups: [{ id: 'g1', name: '核心', parentId: null, order: 0 }],
      items: [{ id: 'i-0', instrumentId: 'cn:0' as never, groupId: 'g1', order: 0, addedAt: 1 }],
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const rows = view.queryAll('.dsh-invest-watchlist-group');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('核心');
    // 选中态落在这个唯一分组上(而不是树里画不出来的「全部」)
    expect(rows[0]?.getAttribute('aria-pressed')).toBe('true');
    const select = part(view, 'group-select') as HTMLSelectElement;
    expect([...select.querySelectorAll('option')].map((one) => one.textContent)).toEqual(['核心']);
    expect(view.text()).not.toContain(DICT_EN['group.all']);
    view.unmount();
  });
});

describe('状态行', () => {
  it('没有行情:等待行情;没有均值与来源', async () => {
    makeFetch(baseDocument(), { noQuotes: true });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(metaText(view)).toContain(DICT_EN['chrome.waiting']);
    expect(part(view, 'meta-avg')).toBeUndefined();
    expect(part(view, 'meta-venue')).toBeUndefined();
    expect(metaText(view)).toMatch(/\d{2}:\d{2}:\d{2}$/);
    view.unmount();
  });

  it('有行情:实时 · 只数 · 均涨跌 · 来源 · 时间', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    const text = metaText(view);
    expect(text.startsWith(
      `● ${DICT_EN['status.live']} · `
      + `${interpolate(DICT_EN['surface.unique'], { n: 2 })} · `
      + `${interpolate(DICT_EN['chrome.avg'], { pct: '+1.00%' })} · FEED · `,
    )).toBe(true);
    expect(text).toMatch(/\d{2}:\d{2}:\d{2}$/);
    expect(part(view, 'meta-avg')?.className).toContain('is-up');
    view.unmount();
  });

  it('均值为负:带符号并染跌色;market 优先作为来源', async () => {
    makeFetch(baseDocument(), { quote: { pct: -2, market: 'binance' } });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(part(view, 'meta-avg')?.textContent).toBe(interpolate(DICT_EN['chrome.avg'], { pct: '-2.00%' }));
    expect(part(view, 'meta-avg')?.className).toContain('is-down');
    expect(part(view, 'meta-venue')?.textContent).toBe('BINANCE');
    view.unmount();
  });

  it('均值与只数同一个集合:筛选后取当前视图,而不是整个文档', async () => {
    makeFetch(baseDocument(), { quoteById: { 'cn:0': { pct: 1 }, 'cn:1': { pct: -3 } } });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    // 全量:两条 → (1 + -3) / 2 = -1.00%
    expect(part(view, 'meta-avg')?.textContent).toBe(interpolate(DICT_EN['chrome.avg'], { pct: '-1.00%' }));
    expect(metaText(view)).toContain(interpolate(DICT_EN['surface.unique'], { n: 2 }));

    await choose(part(view, 'group-select') as HTMLSelectElement, 'g2');
    // 筛选后:只剩 cn:1 → -3.00%;只数同时变成 1
    expect(metaText(view)).toContain(interpolate(DICT_EN['surface.unique'], { n: 1 }));
    expect(part(view, 'meta-avg')?.textContent).toBe(interpolate(DICT_EN['chrome.avg'], { pct: '-3.00%' }));
    view.unmount();
  });

  it('行情年龄决定状态词:过期 / 延迟 / 模拟', async () => {
    makeFetch(baseDocument(), { quote: { asOf: Date.now() - 31 * 60_000 } });
    const stale = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(stale.view)).toContain(DICT_EN['status.stale']);
    expect(part(stale.view, 'watchlist-meta')?.querySelector('.dsh-invest-watchlist-meta-dot')
      ?.className).toContain('is-warn');
    stale.view.unmount();

    makeFetch(baseDocument(), { quote: { asOf: Date.now() - 10 * 60_000 } });
    const delayed = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(delayed.view)).toContain(DICT_EN['status.delayed']);
    delayed.view.unmount();

    makeFetch(baseDocument(), { quote: { providerId: 'dsh-invest:simulated' } });
    const simulated = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(simulated.view)).toContain(DICT_EN['status.simulated']);
    simulated.view.unmount();
  });

  it('状态取最差的一只:一只延迟 + 一只实时 → 延迟', async () => {
    makeFetch(baseDocument(), {
      quoteById: {
        'cn:0': { asOf: Date.now() - 10 * 60_000 },
        'cn:1': { asOf: Date.now() },
      },
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(view)).toContain(DICT_EN['status.delayed']);
    view.unmount();
  });

  it('状态只看当前视图的行:被筛掉的过期行情不拖累别的行', async () => {
    // cn:0(g1)已过期,cn:1(g2)实时。行情 Map 只增不删,所以筛选之后 cn:0 仍在里面。
    makeFetch(baseDocument(), {
      quoteById: {
        'cn:0': { asOf: Date.now() - 31 * 60_000 },
        'cn:1': { asOf: Date.now() },
      },
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    // 全部:两行都在视图里 → 最旧的那只说过期。
    expect(metaText(view)).toContain(DICT_EN['status.stale']);

    await choose(part(view, 'group-select') as HTMLSelectElement, 'g2');
    // 只剩实时那行 → 状态行不能还挂着那个已经不在表里的过期。
    expect(metaText(view)).toContain(DICT_EN['status.live']);
    expect(metaText(view)).not.toContain(DICT_EN['status.stale']);
    view.unmount();
  });

  it('删掉过期行之后,状态行回到实时', async () => {
    // 过期那行排第一:Delete 键删的是选中行。
    makeFetch(baseDocument(), {
      quoteById: {
        'cn:0': { asOf: Date.now() - 31 * 60_000 },
        'cn:1': { asOf: Date.now() },
      },
    });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(view)).toContain(DICT_EN['status.stale']);

    await click(part(view, 'select-first'));
    await flush(async () => {
      part(view, 'key-delete')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((resolve) => { setTimeout(resolve, 140); });
    });
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('1');
    // Store 的行情 Map 仍留着被删那行的行情(它只增不删)—— 状态行不该再读它。
    expect(metaText(view)).toContain(DICT_EN['status.live']);
    expect(metaText(view)).not.toContain(DICT_EN['status.stale']);
    view.unmount();
  });

  it('行情请求失败:手里的旧价格最多算延迟,不再盖「实时」', async () => {
    makeFetch(baseDocument(), { failQuoteRefresh: true });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    expect(metaText(view)).toContain(DICT_EN['status.live']);

    await flush(async () => {
      part(view, 'refresh-button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((resolve) => { setTimeout(resolve, 140); });
    });
    await flush(async () => { await Promise.resolve(); });
    expect(metaText(view)).not.toContain(`● ${DICT_EN['status.live']} `);
    expect(metaText(view)).toContain(DICT_EN['status.delayed']);
    view.unmount();
  });

  it('计数只在状态行出现一次,页脚只剩 Highcharts 署名', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await settleQuotes();
    const count = interpolate(DICT_EN['surface.unique'], { n: 2 });
    expect(view.text().split(count)).toHaveLength(2);
    const footer = view.query('.dsh-invest-watchlist-footer');
    expect(footer?.textContent).toBe('Powered by Highcharts Grid Lite');
    view.unmount();
  });
});

describe('空详情', () => {
  it('没选中:一条 28px 提示;选中后换成详情面板', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(part(view, 'detail-hint')?.textContent).toBe(DICT_EN['surface.selectHint']);
    expect(view.query('.dsh-invest-watchlist-detail')).toBeNull();
    await click(part(view, 'select-first'));
    expect(part(view, 'detail-hint')).toBeUndefined();
    expect(view.query('.dsh-invest-watchlist-detail')).not.toBeNull();
    view.unmount();
  });
});

describe('更多菜单', () => {
  it('四项都在;在工作台打开会调用 openWindow 并收起菜单', async () => {
    makeFetch();
    const { view, invest } = render();
    await flush(async () => { await Promise.resolve(); });
    await openMore(view);
    expect(view.queryAll('[data-testid="more-menu"] [role="menuitem"]')).toHaveLength(4);
    expect(menuItem(view, 'open-window')?.textContent).toBe(DICT_EN['chrome.openWindow']);
    await click(menuItem(view, 'open-window'));
    expect(invest.openWindow).toHaveBeenCalled();
    expect(part(view, 'more-menu')).toBeUndefined();
    view.unmount();
  });

  it('导出不抛;重置按 confirm 决定是否写', async () => {
    const fake = makeFetch();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });

    await openMore(view);
    await click(menuItem(view, 'export'));
    expect(create).toHaveBeenCalled();
    expect(part(view, 'more-menu')).toBeUndefined();

    const before = fake.calls.filter((call) => call.method === 'PUT').length;
    vi.stubGlobal('confirm', () => false);
    await openMore(view);
    await click(menuItem(view, 'reset'));
    expect(fake.calls.filter((call) => call.method === 'PUT').length).toBe(before);

    vi.stubGlobal('confirm', () => true);
    await openMore(view);
    await flush(async () => {
      menuItem(view, 'reset')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fake.calls.filter((call) => call.method === 'PUT').length).toBe(before + 1);
    view.unmount();
  });

  it('导入:选完文件后整份替换', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await openMore(view);
    await flush(async () => {
      menuItem(view, 'import')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(input).not.toBeNull();
    // jsdom 的 File 没有 text();这里只要一个能读出文本的替身(actions 只调 file.text())。
    const content = JSON.stringify(baseDocument());
    Object.defineProperty(input, 'files', { value: [{ text: async () => content }] });
    await flush(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toHaveProperty('document');
    view.unmount();
  });

  it('Esc 关闭并把焦点还给「更多」', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const trigger = part(view, 'more-button') as HTMLElement;
    trigger.focus();
    await openMore(view);
    expect(part(view, 'more-menu')).not.toBeUndefined();
    await flush(() => {
      trigger.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(part(view, 'more-menu')).toBeUndefined();
    expect(document.activeElement).toBe(trigger);
    view.unmount();
  });

  it('触发器与菜单内部的 pointerdown 不关闭;外部 pointerdown 关闭', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await openMore(view);
    const trigger = part(view, 'more-button') as HTMLElement;
    await flush(() => { trigger.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(part(view, 'more-menu')).not.toBeUndefined();
    await flush(() => {
      menuItem(view, 'export')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(part(view, 'more-menu')).not.toBeUndefined();
    await flush(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(part(view, 'more-menu')).toBeUndefined();
    view.unmount();
  });

  it('核心没有 windowType:菜单里没有「在投资工作台打开」', async () => {
    makeFetch();
    const invest = {
      features: ['watchlist'],
      openWindow: vi.fn(),
      setActiveInstrument: vi.fn(),
      watchlist: { features: [], snapshot: () => ({ columns: [], rowActions: [], detailTabs: [] }), subscribe: () => () => undefined },
    };
    const view = mount(createElement(WatchlistSurface, {
      ctx: { effect: () => undefined } as never,
      scope: { kind: 'global', workspaceId: null, sessionId: null } as never,
      visible: true,
      localeSource: createLocaleSource(),
      settings: settingsStore(),
      invest: invest as never,
    }));
    await flush(async () => { await Promise.resolve(); });
    await openMore(view);
    expect(menuItem(view, 'open-window')).toBeUndefined();
    expect(button(view, DICT_EN['chrome.openWindow'])).toBeUndefined();
    view.unmount();
  });

  it('openWindow 抛错不影响界面', async () => {
    const fake = makeFetch();
    fake.setNextRead({
      ok: true,
      status: 200,
      json: async () => ({ document: baseDocument(), revision: 1, source: 'default' }),
    });
    const invest = {
      features: ['windowType', 'watchlist'],
      openWindow: vi.fn(() => { throw new Error('no layer'); }),
      setActiveInstrument: vi.fn(),
      watchlist: { features: [], snapshot: () => ({ columns: [], rowActions: [], detailTabs: [] }), subscribe: () => () => undefined },
    };
    const view = mount(createElement(WatchlistSurface, {
      ctx: { effect: () => undefined } as never,
      scope: { kind: 'global', workspaceId: null, sessionId: null } as never,
      visible: true,
      localeSource: createLocaleSource(),
      settings: settingsStore(),
      invest: invest as never,
    }));
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.sourceDefault']);
    await openMore(view);
    await expect(click(menuItem(view, 'open-window'))).resolves.toBeUndefined();
    view.unmount();
  });
});

describe('视图弹层(列与排序)', () => {
  it('列设置:切显隐与改宽度都写回 view;Esc 把焦点还给「列」', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const trigger = part(view, 'columns-button') as HTMLElement;
    await click(trigger);
    expect(part(view, 'columns-popover')).not.toBeUndefined();
    expect(view.queryAll('input[type="checkbox"]').length).toBeGreaterThan(0);
    await flush(async () => {
      view.queryAll('input[type="checkbox"]')[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(fake.calls.some((call) => call.method === 'PUT')).toBe(true);
    const width = view.queryAll('input[type="number"]')[0];
    await flush(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(width, '200');
      width?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    expect(fake.calls.filter((call) => call.method === 'PUT').length).toBeGreaterThan(1);
    await flush(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(part(view, 'columns-popover')).toBeUndefined();
    expect(document.activeElement).toBe(trigger);
    view.unmount();
  });

  it('外部 pointerdown 关闭视图弹层;点另一个图标会换弹层', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await click(part(view, 'columns-button'));
    expect(part(view, 'columns-popover')).not.toBeUndefined();
    await flush(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(part(view, 'columns-popover')).toBeUndefined();

    await click(part(view, 'columns-button'));
    await click(part(view, 'more-button'));
    expect(part(view, 'columns-popover')).toBeUndefined();
    expect(part(view, 'more-menu')).not.toBeUndefined();
    await click(part(view, 'more-button'));
    expect(part(view, 'more-menu')).toBeUndefined();
    view.unmount();
  });

  it('排序切换写回 view(含方向)', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await click(part(view, 'columns-button'));
    const sort = part(view, 'sort-select') as HTMLSelectElement;
    await choose(sort, 'pct');
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ ops: [{ kind: 'view', view: { sort: { key: 'pct', dir: 'asc' } } }] });

    await click(part(view, 'sort-dir'));
    const puts = fake.calls.filter((call) => call.method === 'PUT');
    expect(puts.at(-1)?.body).toMatchObject({ ops: [{ kind: 'view', view: { sort: { dir: 'desc' } } }] });
    view.unmount();
  });
});

describe('交互', () => {
  it('选中行 → 详情 + 联动 setActiveInstrument', async () => {
    makeFetch();
    const { view, invest } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      view.query('[data-testid="select-first"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(invest.setActiveInstrument).toHaveBeenCalledWith('cn:0', expect.anything());
    expect(view.text()).toContain('cn:0');
    view.unmount();
  });

  it('搜索过滤;清空恢复', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const search = view.query('input[type="search"]');
    expect(search).not.toBeNull();
    await typeInto(search as Element, 'cn:1');
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('1');
    await typeInto(search as Element, '不存在');
    expect(view.text()).toContain(interpolate(DICT_EN['surface.emptySearch'], { q: '不存在' }));
    await typeInto(search as Element, '');
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('2');
    view.unmount();
  });

  it('分组过滤:点「科技」只剩一行', async () => {
    makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      view.queryAll('.dsh-invest-watchlist-group').find((one) => one.textContent?.includes('科技'))
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('[data-testid="rows"]')?.textContent).toBe('1');
    view.unmount();
  });

  it('添加:PUT ops add + 通知', async () => {
    const fake = makeFetch();
    const { view, onNotify } = render();
    await flush(async () => { await Promise.resolve(); });
    const input = view.queryAll('input').find((one) => one.getAttribute('aria-label') === DICT_EN['surface.addPlaceholder']);
    await typeInto(input as Element, 'BTCUSDT');
    await flush(async () => {
      button(view, DICT_EN['surface.add'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ ops: [{ kind: 'add', items: [{ instrumentId: 'binance:BTCUSDT', groupId: 'g1' }] }] });
    expect(onNotify).toHaveBeenCalledWith(expect.stringContaining('BTCUSDT'));
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain('BTCUSDT');
    view.unmount();
  });

  it('裸代码用 settings.activeProvider 补 venue;图表写法归一化', async () => {
    const fake = makeFetch(baseDocument(), { activeProvider: 'coinbase' });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const input = view.queryAll('input').find((one) => one.getAttribute('aria-label') === DICT_EN['surface.addPlaceholder']);
    await typeInto(input as Element, 'BTC-USD');
    await flush(async () => {
      button(view, DICT_EN['surface.add'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fake.calls.find((call) => call.method === 'PUT')?.body)
      .toMatchObject({ ops: [{ kind: 'add', items: [{ instrumentId: 'coinbase:BTC-USD' }] }] });
    await typeInto(input as Element, 'BINANCE.HOST:ETHUSDT');
    await flush(async () => {
      button(view, DICT_EN['surface.add'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const puts = fake.calls.filter((call) => call.method === 'PUT');
    expect(puts.at(-1)?.body)
      .toMatchObject({ ops: [{ kind: 'add', items: [{ instrumentId: 'binance:ETHUSDT' }] }] });
    view.unmount();
  });

  it('消息通知:添加失败/无输入时给出可读提示', async () => {
    makeFetch();
    const { view, onNotify } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => {
      button(view, DICT_EN['surface.add'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(onNotify).toHaveBeenCalledWith(DICT_EN['notice.addInvalid']);
    view.unmount();
  });
});

describe('更多交互', () => {
  it('右键菜单:出现;点「从自选移除」发 remove', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      view.query('[data-testid="context"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('[role="menu"]')).not.toBeNull();
    await flush(async () => {
      view.queryAll('[role="menuitem"]').find((one) => one.textContent === DICT_EN['action.remove'])
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ ops: [{ kind: 'remove' }] });
    expect(view.query('[role="menu"]')).toBeNull();
    view.unmount();
  });

  it('键盘:↓ 选中 / Delete 删除 / / 聚焦搜索 / ContextMenu 开菜单', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      view.query('[data-testid="key-down"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('[data-testid="selected"]')?.textContent).toBe('i-0');

    await flush(async () => {
      view.query('[data-testid="key-delete"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(fake.calls.some((call) => call.method === 'PUT')).toBe(true);

    await flush(() => {
      view.query('[data-testid="key-slash"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.activeElement?.getAttribute('type')).toBe('search');

    await flush(() => {
      view.query('[data-testid="key-context"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('[role="menu"]')).not.toBeNull();
    view.unmount();
  });
});

describe('窄表面裁列', () => {
  /** 可手动触发 resize 的 ResizeObserver 替身。 */
  function stubResizeObserver() {
    let notify: ((width: number) => void) | undefined;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        notify = (width) => {
          callback([{ contentRect: { width } } as ResizeObserverEntry], this as never);
        };
      }
      observe(): void { /* jsdom 没有布局 */ }
      unobserve(): void { /* noop */ }
      disconnect(): void { /* noop */ }
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    return {
      resize(width: number): void { notify?.(width); },
    };
  }

  /** 表格实际收到的列 id。 */
  function columnIds(view: ReturnType<typeof mount>): string[] {
    const text = view.query('[data-testid="column-ids"]')?.textContent ?? '';
    return text === '' ? [] : text.split(',');
  }

  it('400px 只留 name/price/pct;500px 加上 spark/chg(不含 status)', async () => {
    makeFetch();
    const resize = stubResizeObserver();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => { resize.resize(400); });
    expect(columnIds(view)).toEqual([
      'dsh-invest-watchlist:name',
      'dsh-invest-watchlist:price',
      'dsh-invest-watchlist:pct',
    ]);
    await flush(() => { resize.resize(500); });
    expect(columnIds(view)).toEqual([
      'dsh-invest-watchlist:name',
      'dsh-invest-watchlist:price',
      'dsh-invest-watchlist:pct',
      'dsh-invest-watchlist:chg',
      'dsh-invest-watchlist:spark',
    ]);
    await flush(() => { resize.resize(700); });
    expect(columnIds(view)).toContain('dsh-invest-watchlist:status');
    view.unmount();
  });

  it('700px 显示全部默认可见列(成交额/换手/量比仍是默认隐藏)', async () => {
    makeFetch();
    const resize = stubResizeObserver();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => { resize.resize(700); });
    expect(columnIds(view)).toHaveLength(6);
    expect(columnIds(view)).not.toContain('dsh-invest-watchlist:amount');
    view.unmount();
  });

  it('自动隐藏不写回 view:缩放不发 PUT;列菜单仍有全部 9 列', async () => {
    const fake = makeFetch();
    const resize = stubResizeObserver();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => { resize.resize(400); });
    expect(fake.calls.some((call) => call.method === 'PUT')).toBe(false);
    await click(part(view, 'columns-button'));
    expect(view.queryAll('input[type="checkbox"]')).toHaveLength(9);
    view.unmount();
  });

  it('换档重建后选中项还是同一个(selectedId 不被丢)', async () => {
    makeFetch();
    const resize = stubResizeObserver();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      view.query('[data-testid="select-first"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('[data-testid="selected"]')?.textContent).toBe('i-0');
    await flush(() => { resize.resize(400); });
    expect(view.query('[data-testid="selected"]')?.textContent).toBe('i-0');
    view.unmount();
  });

  it('用户隐藏的列在任何宽度都不回来', async () => {
    makeFetch({
      ...baseDocument(),
      view: {
        sort: { key: 'order', dir: 'asc' },
        columns: [{ id: 'dsh-invest-watchlist:pct', order: 0, width: 80, visible: false }],
      },
    });
    const resize = stubResizeObserver();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => { resize.resize(700); });
    expect(columnIds(view)).not.toContain('dsh-invest-watchlist:pct');
    view.unmount();
  });
});

describe('表格样式契约', () => {
  it('数字被裁时不用省略号;视口可横向滚动;首列吸附', () => {
    for (const rule of WATCHLIST_CSS.match(/\.dsh-invest-watchlist-grid[^{]*\{[^}]*\}/g) ?? []) {
      expect(rule).not.toContain('ellipsis');
    }
    expect(WATCHLIST_CSS).not.toMatch(/\.dsh-invest-watchlist-table\s*\{[^}]*overflow:\s*hidden/);
    expect(WATCHLIST_CSS).toContain('position: sticky');
    expect(WATCHLIST_CSS).toContain('white-space: nowrap');
  });

  it('吸附底色取自面板自己的 --wl-bg,不引宿主没声明的令牌', () => {
    expect(WATCHLIST_CSS).toMatch(/--wl-surface:\s*var\(--wl-bg\)\s*;/);
    expect(WATCHLIST_CSS).not.toMatch(/--wl-surface:[^;]*--dsw-alias-bg-elevated/);
    // 宿主的 elevated 令牌并没有声明过,引它只会落到写死的深色 fallback。
    expect(WATCHLIST_CSS).not.toContain('--dsw-alias-bg-elevated');
  });

  it('柔和底色用宿主声明过的 --dsw-alias-bg-layer-1(带半透明 fallback)', () => {
    expect(WATCHLIST_CSS).toContain('--wl-bg-soft: var(--dsw-alias-bg-layer-1,');
    expect(WATCHLIST_CSS).toContain('--wl-bg-soft: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06))');
    expect(WATCHLIST_CSS).not.toMatch(/--wl-bg-soft:[^;]*--dsw-alias-bg-elevated/);
  });

  it('表头/行 hover 用半透明染色,深浅主题都看得见', () => {
    expect(WATCHLIST_CSS).toContain('--wl-bg-hover: var(--dsw-alias-interactive-bg-hover,');
    expect(WATCHLIST_CSS).toMatch(/--hcg-header-background: var\(--wl-surface-soft\)/);
    expect(WATCHLIST_CSS).toMatch(/--hcg-row-hover-background: var\(--wl-bg-hover\)/);
  });

  it('紧凑密度用 26px 行高', () => {
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-grid\.is-compact \.hcg-table tbody td \{[^}]*height:\s*26px/);
  });

  it('工具栏 32px 不换行;图标按钮 28×28;状态行单行省略;空详情 28px', () => {
    const toolbarBlocks = [...WATCHLIST_CSS.matchAll(/\.dsh-invest-watchlist-toolbar \{([^}]*)\}/g)]
      .map((match) => match[1] ?? '');
    // 曾经有过一块没人用的旧规则(位置更靠后),它靠级联把新规则整条盖掉了。
    expect(toolbarBlocks).toHaveLength(1);
    expect(toolbarBlocks[0]).toContain('flex-wrap: nowrap');
    expect(toolbarBlocks[0]).toContain('height: 32px');
    for (const block of toolbarBlocks) {
      expect(block).not.toContain('flex-wrap: wrap');
      expect(block).not.toContain('margin-left: auto');
    }
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-icon-button \{[^}]*width: 28px/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-icon-button \{[^}]*height: 28px/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-meta \{[^}]*white-space: nowrap/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-meta \{[^}]*text-overflow: ellipsis/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-detail-hint \{[^}]*height: 28px/);
  });

  it('分组栏与分组下拉由同一个容器查询(559px)决定,不会同时出现', () => {
    const block = WATCHLIST_CSS.slice(WATCHLIST_CSS.indexOf('@container (max-width: 559px)'));
    expect(block).toMatch(/\.dsh-invest-watchlist-sidebar \{\s*display: none/);
    expect(block).toMatch(/\.dsh-invest-watchlist-group-select \{\s*display: block/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-group-select \{[^}]*display: none/);
  });

  it('工具栏的真实级联是不换行、不右对齐(jsdom 计算样式)', async () => {
    makeFetch();
    // 把产物样式真的挂进文档:重复块/被覆盖的声明在这里才会露出来。
    const style = document.createElement('style');
    style.textContent = WATCHLIST_CSS;
    document.head.appendChild(style);
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const computed = getComputedStyle(part(view, 'watchlist-toolbar') as HTMLElement);
    expect(computed.flexWrap).toBe('nowrap');
    expect(computed.marginLeft).toBe('0px');
    expect(computed.height).toBe('32px');
    view.unmount();
    style.remove();
  });

  it('所有可点控件都有键盘焦点环', () => {
    expect(WATCHLIST_CSS).toContain(':focus-visible');
    expect(WATCHLIST_CSS).toMatch(/:focus-visible[^{]*\{[^}]*outline: 2px solid var\(--wl-accent\)/);
  });
});
