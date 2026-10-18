/**
 * 自选表面:空态、筛选、选中、添加、列设置、错误与降级。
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

/** 一个按 URL 分派的 fetch。 */
function makeFetch(initial: WatchlistDocument = baseDocument(), activeProvider = 'binance') {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  let doc = initial;
  let nextRead: { ok: boolean; status: number; json(): Promise<unknown> } | undefined;
  const fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, ...(init?.body === undefined ? {} : { body: JSON.parse(init.body) }) });
    if (url.includes('/settings')) {
      return { ok: true, status: 200, json: async () => ({ settings: { activeProvider } }) };
    }
    if (method === 'GET' && url.includes('/watchlist') && nextRead !== undefined) {
      const response = nextRead;
      nextRead = undefined;
      return response;
    }
    if (url.includes('/quotes')) {
      const ids = decodeURIComponent(url.split('ids=')[1] ?? '').split(',').filter(Boolean);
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
            asOf: 1,
            fetchedAt: 1,
            stale: false,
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

/** 按文本找按钮。 */
function button(view: ReturnType<typeof mount>, text: string): HTMLElement | undefined {
  return view.queryAll('button').find((one) => one.textContent === text) as HTMLElement | undefined;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('数据态', () => {
  it('空文档:空态 + 计数 0', async () => {
    makeFetch({ ...baseDocument(), items: [] });
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain(DICT_EN['surface.empty']);
    expect(view.text()).toContain('0');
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
    const fake = makeFetch(baseDocument(), 'coinbase');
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

  it('立即刷新再发一次 GET', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const before = fake.calls.filter((call) => call.method === 'GET' && call.url.endsWith('/watchlist')).length;
    await flush(async () => {
      button(view, DICT_EN['surface.refresh'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const after = fake.calls.filter((call) => call.method === 'GET' && call.url.endsWith('/watchlist')).length;
    expect(after).toBeGreaterThan(before);
    view.unmount();
  });

  it('列设置:切显隐与改宽度都写回 view', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      button(view, DICT_EN['surface.columns'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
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
    view.unmount();
  });

  it('排序切换写回 view', async () => {
    const fake = makeFetch();
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    const sort = view.query('select');
    await flush(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(sort, 'pct');
      sort?.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ ops: [{ kind: 'view' }] });
    view.unmount();
  });

  it('「在投资工作台打开」只在核心支持 windowType 时出现并调用 openWindow', async () => {
    makeFetch();
    const { view, invest } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      button(view, DICT_EN['surface.openWindow'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(invest.openWindow).toHaveBeenCalled();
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

  it('导出不抛;重置按 confirm 决定是否写', async () => {
    const fake = makeFetch();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { view } = render();
    await flush(async () => { await Promise.resolve(); });
    await flush(() => {
      button(view, DICT_EN['action.export'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(create).toHaveBeenCalled();

    const before = fake.calls.filter((call) => call.method === 'PUT').length;
    vi.stubGlobal('confirm', () => false);
    await flush(() => {
      button(view, DICT_EN['action.reset'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(fake.calls.filter((call) => call.method === 'PUT').length).toBe(before);

    vi.stubGlobal('confirm', () => true);
    await flush(async () => {
      button(view, DICT_EN['action.reset'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fake.calls.filter((call) => call.method === 'PUT').length).toBe(before + 1);
    view.unmount();
  });

  it('source=default 有提示;openWindow 抛错不影响界面', async () => {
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
    expect(() => {
      button(view, DICT_EN['surface.openWindow'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }).not.toThrow();
    view.unmount();
  });

  it('核心没有 windowType:不显示「在投资工作台打开」', async () => {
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
    expect(button(view, DICT_EN['surface.openWindow'])).toBeUndefined();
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
    await flush(() => {
      button(view, DICT_EN['surface.columns'])?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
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
    expect(WATCHLIST_CSS).toContain('text-overflow: clip');
    expect(WATCHLIST_CSS).not.toContain('ellipsis');
    expect(WATCHLIST_CSS).not.toMatch(/\.dsh-invest-watchlist-table\s*\{[^}]*overflow:\s*hidden/);
    expect(WATCHLIST_CSS).toContain('position: sticky');
    expect(WATCHLIST_CSS).toContain('white-space: nowrap');
  });

  it('吸附底色取自面板自己的 --wl-bg,不引宿主没声明的令牌', () => {
    expect(WATCHLIST_CSS).toMatch(/--wl-surface:\s*var\(--wl-bg\)\s*;/);
    expect(WATCHLIST_CSS).not.toMatch(/--wl-surface:[^;]*--dsw-alias-bg-elevated/);
  });

  it('柔和底色用宿主声明过的 --dsw-alias-bg-layer-1(带半透明 fallback)', () => {
    expect(WATCHLIST_CSS).toContain('--wl-bg-soft: var(--dsw-alias-bg-layer-1,');
    expect(WATCHLIST_CSS).toContain('--wl-bg-soft: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06))');
    expect(WATCHLIST_CSS).not.toMatch(/--wl-bg-soft:[^;]*--dsw-alias-bg-elevated/);
  });

  it('紧凑密度用 26px 行高', () => {
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-grid\.is-compact \.hcg-table tbody td \{[^}]*height:\s*26px/);
  });
});
