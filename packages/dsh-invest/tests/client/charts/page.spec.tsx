/**
 * 标签页宿主：列表、切换、新建、关闭、失败重试。
 *
 * 最要紧的一条是**顺序**：切 tab 之前先把当前那张落盘（flush），否则拖动后那 1 秒
 * 内的画线会跟着旧组件一起消失。这条用一个纯函数 `switchToChart` 钉住，组件只负责
 * 把它接起来。
 * @module tests/client/charts/page
 */

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../src/client/chart/vela-controller.ts', () => import('../chart/fake-vela.ts'));

import { ChartTabsPage, switchToChart } from '../../../src/client/components/chart-tabs-page.tsx';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import { mountShell, type FetchInitLike, type FetchLike, type FetchResponseLike, type Shell } from '../../../src/client/shell.ts';
import type { WebSocketLike } from '../../../src/client/channel/client.ts';
import type { ChartSummary } from '../../../src/shared/charts.ts';
import { DEFAULT_CHART_DOCUMENT } from '../../../src/shared/document.ts';
import { TestCtx } from '../helpers/harness.ts';
import { flush, mount } from '../helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 不连网也不重连的 socket。 */
class SilentSocket implements WebSocketLike {
  readyState = 1;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  send(): void { /* 这条通道不是本文件的断言对象 */ }
  close(): void { /* 同上 */ }
  addEventListener(): void { /* 同上 */ }
  removeEventListener(): void { /* 同上 */ }
}

/** 一次响应。 */
function response(status: number, body: unknown): FetchResponseLike {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** 一张摘要。 */
function summary(slug: string, name: string): ChartSummary {
  return {
    slug, name, symbol: `BINANCE:${slug.toUpperCase()}`, timeframe: '60',
    revision: 1, updatedAt: 1, source: 'file',
  };
}

/** 一个会记住 open/active 的假图库。 */
function fakeServer(initial: ChartSummary[] = [summary('btc', 'BTC'), summary('eth', 'ETH')]) {
  const state = {
    charts: [...initial],
    open: initial.map((chart) => chart.slug),
    active: initial[0]?.slug ?? null as string | null,
  };
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  let failList = false;
  const fetchImpl: FetchLike = async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url: input, method, ...(body === undefined ? {} : { body }) });
    if (input === '/dsh-invest/settings') {
      return response(200, { settings: { activeProvider: 'binance', proxies: {} } });
    }
    if (input.includes('/sources')) return response(200, { sources: [] });
    if (input === '/dsh-invest/charts') {
      if (method === 'GET') {
        if (failList) return response(500, { code: 'not-implemented', message: '列表坏了' });
        return response(200, { charts: state.charts, open: state.open, active: state.active });
      }
      const parsed = JSON.parse(body ?? '{}') as { name?: string };
      const slug = (parsed.name ?? 'new').toLowerCase();
      const added = summary(slug, parsed.name ?? 'new');
      state.charts = [...state.charts, added];
      state.open = [...state.open, slug];
      state.active = slug;
      return response(201, { slug });
    }
    if (input === '/dsh-invest/charts/active') {
      const parsed = JSON.parse(body ?? '{}') as { active: string | null; open?: string[] };
      state.active = parsed.active;
      if (parsed.open !== undefined) state.open = parsed.open;
      return response(200, { schemaVersion: 1, open: state.open, active: state.active });
    }
    if (input.startsWith('/dsh-invest/charts/')) {
      return response(200, { document: DEFAULT_CHART_DOCUMENT, revision: 1, source: 'file' });
    }
    return response(404, { code: 'not-found', message: input });
  };
  return {
    calls,
    state,
    setFailList(value: boolean) { failList = value; },
    fetchImpl,
  };
}

/** 挂壳并返回。 */
function mountWith(server: ReturnType<typeof fakeServer>): Shell {
  return mountShell(new TestCtx(), {
    WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
    fetchImpl: server.fetchImpl,
  });
}

/** 等 React 与请求都落定。 */
async function settle(): Promise<void> {
  await flush(() => {});
  await flush(() => {});
}

const servers: Array<ReturnType<typeof fakeServer>> = [];

beforeEach(() => { servers.length = 0; });
afterEach(() => { servers.length = 0; });

describe('switchToChart', () => {
  test('先 flush 再改 active', async () => {
    const order: string[] = [];
    await switchToChart({
      flush: async () => { order.push('flush'); },
      activate: async () => { order.push('activate'); },
      onFlushTimeout: () => order.push('timeout'),
      timeoutMs: 50,
    }, 'b');
    expect(order).toEqual(['flush', 'activate']);
  });

  test('flush 超时：仍然切过去，并回调一次 onFlushTimeout', async () => {
    const order: string[] = [];
    await switchToChart({
      flush: () => new Promise(() => { /* 永不 resolve */ }),
      activate: async () => { order.push('activate'); },
      onFlushTimeout: () => order.push('timeout'),
      timeoutMs: 5,
    }, 'b');
    expect(order).toEqual(['timeout', 'activate']);
  });
});

describe('ChartTabsPage', () => {
  test('加载后渲染 open 里的 tab，并把当前图挂起来', async () => {
    const server = fakeServer();
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    const tabs = view.queryAll('.dsh-invest-chart-tabs [role="tab"]');
    expect(tabs.map((tab) => tab.getAttribute('data-slug'))).toEqual(['btc', 'eth']);
    expect(server.calls.some((call) => call.url === '/dsh-invest/charts/btc')).toBe(true);
    view.unmount();
  });

  test('切换：先 flush（当前图的写入）再 PUT active，并挂上新图', async () => {
    const server = fakeServer();
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    view.queryAll('.dsh-invest-chart-tabs [role="tab"]')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    const put = server.calls.find((call) => call.method === 'PUT' && call.url === '/dsh-invest/charts/active');
    expect(put?.body).toBe(JSON.stringify({ active: 'eth', open: ['btc', 'eth'] }));
    expect(server.calls.some((call) => call.url === '/dsh-invest/charts/eth')).toBe(true);
    view.unmount();
  });

  test('关闭当前 tab：不发 DELETE，active 落到邻居（右优先）', async () => {
    const server = fakeServer();
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    view.queryAll('.dsh-invest-chart-tab-close')[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(server.calls.some((call) => call.method === 'DELETE')).toBe(false);
    const put = server.calls.filter((call) => call.method === 'PUT' && call.url === '/dsh-invest/charts/active').at(-1);
    expect(put?.body).toBe(JSON.stringify({ active: 'eth', open: ['eth'] }));
    expect(view.queryAll('.dsh-invest-chart-tabs [role="tab"]').map((tab) => tab.getAttribute('data-slug'))).toEqual(['eth']);
    view.unmount();
  });

  test('新建：POST /charts → 重新取列表 → 新 tab 成为 active', async () => {
    const server = fakeServer();
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    view.query('.dsh-invest-chart-tabs-new')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(server.calls.some((call) => call.method === 'POST' && call.url === '/dsh-invest/charts')).toBe(true);
    const active = view.query('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]');
    expect(active?.getAttribute('data-slug')).toBe('new');
    view.unmount();
  });

  test('菜单里的导入：打开导入对话框', async () => {
    const server = fakeServer();
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();
    await flush(() => { view.query('.dsh-invest-chart-tabs-menu')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush(() => { view.query('[data-role="import"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(view.query('.dsh-invest-charts-import')).not.toBeNull();
    view.unmount();
  });

  test('全部布局里删除非当前图：只 DELETE，active 不变', async () => {
    const server = fakeServer();
    servers.push(server);
    // DELETE 要能命中服务端替身
    const original = server.fetchImpl;
    const deletes: string[] = [];
    const inner: FetchLike = async (input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'DELETE') {
        deletes.push(input);
        return response(200, { slug: 'eth' });
      }
      return original(input, init);
    };
    mountShell(new TestCtx(), {
      WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
      fetchImpl: inner,
    });
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();
    await flush(() => { view.query('.dsh-invest-chart-tabs-menu')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush(() => { view.query('[data-role="all"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const rows = view.queryAll('.dsh-invest-all-charts-row');
    expect(rows).toHaveLength(2);
    await flush(() => { rows[1]?.querySelector('.dsh-invest-all-charts-delete')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush(() => { view.query('.dsh-invest-all-charts-confirmed')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(deletes).toEqual(['/dsh-invest/charts/eth']);
    view.unmount();
  });

  test('列表失败：显示可重试说明；重试成功后正常渲染', async () => {
    const server = fakeServer();
    server.setFailList(true);
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    expect(view.text()).toContain(t('chartTabs.listFailed'));
    const retry = view.query('.dsh-invest-chart-tabs-retry');
    expect(retry).not.toBeNull();

    server.setFailList(false);
    retry?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(view.queryAll('.dsh-invest-chart-tabs [role="tab"]')).toHaveLength(2);
    view.unmount();
  });

  test('一张图都没有：空态 + 新建按钮', async () => {
    const server = fakeServer([]);
    servers.push(server);
    mountWith(server);
    const view = mount(createElement(ChartTabsPage, { t }));
    await settle();

    expect(view.text()).toContain(t('chartTabs.empty'));
    expect(view.query('.dsh-invest-chart-tabs-empty-new')).not.toBeNull();
    view.unmount();
  });


});
