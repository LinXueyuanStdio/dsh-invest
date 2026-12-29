/**
 * 「动作」页签：三块卡片、取数状态、痕迹轮询与刷新。
 * @module tests/client/actions-tab
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionsTab } from '../../src/client/components/actions-tab.tsx';
import { resetActionsViewStateForTests } from '../../src/client/actions-view-state.ts';
import { createLocaleHub } from '../../src/client/i18n.ts';
import type { FetchLike } from '../../src/client/action-catalog.ts';
import { mount, sessionView } from './helpers.tsx';

const CATALOG = {
  ok: true,
  apiVersion: 1,
  generatedAt: 1,
  host: { version: '1', build: 'b' },
  client: { connected: true, paths: ['chart', 'watchlist'], path: 'chart' },
  actions: [
    {
      name: 'chart.run_script', side: 'host', title: '跑脚本',
      args: { type: 'object', required: ['script'], properties: { script: { type: 'string' } } },
      idempotency: 'mutable', example: { name: 'chart.run_script', args: { script: '<string>' } },
    },
    {
      name: 'page.screenshot', side: 'client', title: '截图',
      args: { type: 'object' }, idempotency: 'pure',
    },
    {
      name: 'executor.submit', side: 'host', class: 'display', title: '提交一个执行会话 action',
      args: { type: 'object', required: ['executorSessionId', 'name', 'target'], properties: { executorSessionId: { type: 'string' }, name: { type: 'string' }, target: { type: 'object' } } },
      idempotency: 'mutable',
    },
  ],
};

const NOW = Date.now();
const TRACES = {
  executorSessionId: 'es_1',
  ok: true,
  apiVersion: 1,
  since: NOW - 60_000,
  total: 4,
  traces: [
    { at: NOW - 1_000, action: 'chart.run_script', meta: false, outcome: 'ok', ms: 12, sessionId: 'agent-1', argKeys: ['script'], payload: '{"script":"chart.run"}' },
    { at: NOW - 2_000, action: 'order.place', meta: false, outcome: 'rejected', code: 'bad-args', ms: 5, argKeys: ['qty'] },
    { at: NOW - 3_000, action: 'page.screenshot', meta: false, outcome: 'failed', code: 'timeout', ms: 3000, argKeys: [] },
    { at: NOW - 4_000, action: 'list_actions', meta: true, outcome: 'ok', ms: 1, argKeys: ['query'] },
  ],
};

const SUMMARY = {
  executorSessionId: 'es_1',
  ok: true,
  statistics: {
    current: { total: 400, ok: 200, failed: 100, rejected: 100, averageMs: 755, p95Ms: 3000 },
    previous: { total: 0, ok: 0, failed: 0, rejected: 0, averageMs: 0, p95Ms: 0 },
    actions: TRACES.traces.map(row => ({ action: row.action, calls: 100, totalMs: 100 * row.ms, maxMs: row.ms })),
    buckets: Array.from({ length: 48 }, (_, index) => ({
      start: NOW - 48000 + index * 1000, end: NOW - 47001 + index * 1000,
      calls: index < 4 ? 100 : 0, issues: index < 2 ? 100 : 0, totalMs: 0,
    })),
  },
};

type Reply = { ok: boolean; status: number; body: unknown };

function client(replies: { catalog?: Reply[]; traces?: Reply[]; stats?: Reply[] } = {}) {
  const calls: string[] = [];
  const catalogQueue = [...(replies.catalog ?? [])];
  const statsQueue = [...(replies.stats ?? [])];
  const traceQueue = [...(replies.traces ?? [])];
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    if (url.includes('view=stats')) {
      const reply = statsQueue.shift() ?? { ok: true, status: 200, body: SUMMARY };
      return { ok: reply.ok, status: reply.status, json: async () => reply.body };
    }
    if (url.includes('/action-traces') && !traceQueue.length) {
      const params = new URL(url, 'http://localhost').searchParams;
      const action = params.get('action');
      const outcome = params.get('outcome');
      const search = params.get('search');
      if (search || outcome || action) {
        const matches = TRACES.traces.filter(trace => (!action || trace.action === action)
          && (!search || trace.code === search));
        const counts = { total: matches.length, ok: 0, failed: 0, rejected: 0 };
        for (const trace of matches) counts[trace.outcome as 'ok' | 'failed' | 'rejected']++;
        const traces = matches.filter(trace => !outcome || trace.outcome === outcome);
        return { ok: true, status: 200, json: async () => ({ ...TRACES, traces, counts }) };
      }
    }
    const queue = url.includes('/action-traces') ? traceQueue : catalogQueue;
    const reply = queue.shift() ?? (url.includes('/action-traces')
      ? { ok: true, status: 200, body: TRACES }
      : { ok: true, status: 200, body: CATALOG });
    return { ok: reply.ok, status: reply.status, json: async () => reply.body };
  };
  return { calls, fetchImpl };
}

function render(fetchImpl: FetchLike, view = sessionView()) {
  return mount(<ActionsTab view={view} selectedAccountIds={[]} hub={createLocaleHub('zh')} fetchImpl={fetchImpl} />);
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => { element.click(); });
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}

/** 等一帧：useSurfaceWindow 的滚动/焦点调度在 rAF 里。 */
async function nextFrame(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
}

afterEach(() => { vi.useRealTimers(); });

describe('动作页签', () => {
  beforeEach(() => { resetActionsViewStateForTests(); });

  it('默认展示调用监控，切换到动作目录时隐藏监控', async () => {
    const { calls, fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    expect(tree.query('[data-actions-tab]')).not.toBeNull();
    expect(calls.some((url) => url.includes('/action-catalog?sessionId=agent-1'))).toBe(true);
    expect(calls.some((url) => url.includes('/action-traces?sessionId=agent-1'))).toBe(true);
    for (const text of ['动作', 'Compose 动作', 'invest_action 目录', '动作事件', '数据统计', '耗时统计', 'Binance Perp', 'Longbridge']) {
      expect(tree.text()).toContain(text);
    }
    expect(tree.query('[data-compose-action="order.place"]')).not.toBeNull();
    expect(tree.query('[data-compose-action="session.status"]')).not.toBeNull();
    expect(tree.query('[data-catalog-row="chart.run_script"]')).not.toBeNull();
    expect(tree.query('[data-catalog-row="executor.submit"]')).not.toBeNull();
    expect(tree.query('[data-section="kpi"]')).not.toBeNull();
    expect(tree.queryAll('[data-section="kpi"] [data-kpi]')).toHaveLength(4);
    expect(tree.query('[data-section="stats"]')).not.toBeNull();
    const monitor = tree.query('.dsh-invest-executor-context-act-monitor')!;
    const directory = tree.query('.dsh-invest-executor-context-act-directory')!;
    expect(monitor.hasAttribute('hidden')).toBe(false);
    expect(directory.hasAttribute('hidden')).toBe(true);
    await click(tree.query('[data-panel="directory"]')!);
    expect(monitor.hasAttribute('hidden')).toBe(true);
    expect(directory.hasAttribute('hidden')).toBe(false);
    await click(tree.query('[data-panel="monitor"]')!);
    expect(tree.query('[data-section="actions-events"]')).not.toBeNull();
    expect(tree.query('[data-section="latency"]')).not.toBeNull();
    expect(tree.query('[data-section="trend"]')).not.toBeNull();
    expect(tree.queryAll('[data-trend-chart] button')).toHaveLength(16);
    expect(tree.queryAll('[data-donut]')).toHaveLength(4);
    expect(tree.query('[data-donut="耗时统计"]')).not.toBeNull();
    expect(tree.queryAll('[data-latency-buckets] i')).toHaveLength(16);
    expect(tree.text()).toContain('数据统计');
    expect(tree.query('[data-catalog-group]')).toBeNull();
    expect(tree.text()).toContain('{"script":"chart.run"}');
    expect(tree.query('[data-trace="order.place"]')?.getAttribute('data-outcome')).toBe('rejected');
    expect(tree.query('[data-trace="page.screenshot"]')?.getAttribute('data-outcome')).toBe('failed');
    expect(tree.text()).toContain('未完成');
    expect(tree.text()).toContain('失败');
    expect(tree.query('[data-ready-path]')).toBeNull();
    expect(tree.text()).not.toContain('痕迹只保留');
    tree.unmount();
  });

  it('耗时图例 hover 跨卡高亮、tooltip、点击筛动作并可排序', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    const latency = tree.query('[data-section="latency"]')!;
    const slice = [...latency.querySelectorAll('.dsh-invest-executor-context-act-slice')].find((row) => row.textContent?.includes('page.screenshot')) as HTMLElement;
    await act(async () => { slice.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    await settle();
    expect(tree.query('[data-trace="page.screenshot"]')?.getAttribute('data-highlight')).toBe('true');
    expect(tree.query('[data-catalog-row="page.screenshot"]')?.getAttribute('data-highlight')).toBe('true');

    const block = latency.querySelector('.dsh-invest-executor-context-act-pie-block') as HTMLElement;
    await act(async () => { block.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 40, clientY: 40 })); });
    await settle();
    const tip = tree.query('.dsh-invest-executor-context-act-tip');
    expect(tip?.textContent).toContain('page.screenshot');
    expect(tip?.getAttribute('role')).toBe('tooltip');
    expect(slice.getAttribute('aria-describedby')).toBe(tip?.id);

    const colorBefore = (slice.querySelector('.dsh-invest-executor-context-act-slice-dot') as HTMLElement).style.background;
    await click(slice);
    expect(slice.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-action-filter-clear]')).not.toBeNull();
    expect(tree.queryAll('[data-section="actions-events"] [data-trace]').every((row) => row.getAttribute('data-trace') === 'page.screenshot')).toBe(true);
    await click(tree.query('[data-action-filter-clear]') as HTMLElement);
    expect(tree.queryAll('[data-section="actions-events"] [data-trace]').length).toBeGreaterThan(1);

    await click(tree.query('[data-latency-sort="name"]') as HTMLElement);
    expect(tree.query('[data-section="latency"] .dsh-invest-executor-context-act-slice')?.textContent).toContain('chart.run_script');
    const afterSort = [...tree.queryAll('[data-section="latency"] .dsh-invest-executor-context-act-slice')]
      .find((row) => row.textContent?.includes('page.screenshot'));
    expect((afterSort?.querySelector('.dsh-invest-executor-context-act-slice-dot') as HTMLElement).style.background).toBe(colorBefore);
    tree.unmount();
  });

  it('动作事件列表支持方向键 roving 焦点', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    const traceRows = (): HTMLElement[] => tree.queryAll('[data-trace-row]');
    await act(async () => { traceRows()[0]!.focus(); });
    await act(async () => {
      traceRows()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(document.activeElement).toBe(traceRows()[1]);
    tree.unmount();
  });

  it('时间范围可切换，复制按钮复制当前事件', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-range="5m"]') as HTMLElement);
    expect(tree.query('[data-range="5m"]')?.getAttribute('aria-pressed')).toBe('true');
    await click(tree.query('[data-events-copy]') as HTMLElement);
    expect(writeText).toHaveBeenCalledOnce();
    expect(String(writeText.mock.calls[0]?.[0])).toContain('chart.run_script');
    tree.unmount();
  });

  it('动作事件超过窗口时只渲染可视窗口', async () => {
    const traces = Array.from({ length: 35 }, (_, index) => ({
      at: NOW - index * 1_000, action: `a.${index}`, meta: false,
      outcome: 'ok' as const, ms: index + 1, argKeys: [],
    }));
    const { fetchImpl } = client({
      traces: [{ ok: true, status: 200, body: { ok: true, apiVersion: 1, executorSessionId: 'es_1', since: NOW - 60_000, total: traces.length, traces } }],
    });
    const tree = render(fetchImpl);
    await settle();
    const rendered = tree.queryAll('[data-section="actions-events"] [data-trace]');
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.length).toBeLessThan(35);
    expect(tree.query('[data-events-more]')).toBeNull();
    const body = tree.query('[data-section="actions-events"] .dsh-invest-executor-context-act-card-body') as HTMLElement;
    await act(async () => {
      body.scrollTop = 600;
      body.dispatchEvent(new Event('scroll'));
    });
    await nextFrame();
    expect(tree.query('[data-section="actions-events"] [data-trace]')?.getAttribute('data-trace')).not.toBe('a.0');
    tree.unmount();
  });

  it('执行器图例与环段共用 key，hover 能联动', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    const stats = tree.query('[data-section="stats"]')!;
    const first = stats.querySelector('.dsh-invest-executor-context-act-slice') as HTMLElement;
    await act(async () => { first.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    await settle();
    const donut = stats.querySelector('[data-donut="执行器可用性"]')!;
    expect(donut.querySelector('.dsh-invest-executor-context-act-donut-seg[data-on="true"]')?.getAttribute('aria-label')).toBe('Binance Perp');
    tree.unmount();
  });

  it('图例 focus 也显示 tooltip', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    const slice = [...tree.queryAll('[data-section="latency"] .dsh-invest-executor-context-act-slice')]
      .find((row) => row.textContent?.includes('page.screenshot')) as HTMLElement;
    await act(async () => { slice.focus(); });
    await settle();
    expect(slice.getAttribute('aria-describedby')).not.toBeNull();
    expect(tree.query('.dsh-invest-executor-context-act-tip')?.textContent).toContain('page.screenshot');
    tree.unmount();
  });

  it('Compose 行可展开 schema；目录可搜索、看详情与示例', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    const row = tree.query('[data-compose-action="order.place"]')!;
    await click(row);
    await settle();
    expect(tree.query('[data-compose-detail]')?.textContent).toContain('inputSchema');
    expect(tree.query('[data-compose-detail]')?.textContent).toContain('qty');

    const search = tree.query('[data-catalog-search]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(search, 'CHAR');
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle();
    expect(tree.queryAll('[data-catalog-row]')).toHaveLength(1);
    await click(tree.query('[data-catalog-row="chart.run_script"]')!);
    await settle();
    expect(tree.query('[data-catalog-row="chart.run_script"]')?.getAttribute('aria-expanded')).toBe('true');
    expect(tree.query('[data-catalog-detail]')?.textContent).toContain('跑脚本');
    expect(tree.query('[data-catalog-param="script"]')?.textContent).toContain('script');
    expect(tree.query('[data-catalog-param="script"]')?.textContent).toContain('string');
    expect(tree.query('[data-catalog-example]')?.textContent).toContain('<string>');
    expect(tree.query('[data-catalog-schema]')).toBeNull();
    await click(tree.query('[data-schema-toggle]') as HTMLButtonElement);
    await settle();
    expect(tree.query('[data-catalog-schema]')?.textContent).toContain('"type": "object"');

    const side = tree.query('[data-side="client"]')!;
    await click(side);
    await settle();
    expect(tree.queryAll('[data-catalog-row]')).toHaveLength(0);
    expect(tree.text()).toContain('没有匹配的动作');
    tree.unmount();
  });

  it('Compose 可按账户或动作名搜索，不改变 invest_action 目录', async () => {
    const tree = render(client().fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    const search = tree.query('[data-compose-search]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const keyword of ['BINANCE', 'order.place']) {
      setValue.call(search, keyword);
      await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })); });
      expect(tree.query('[data-compose-action="order.place"]')).not.toBeNull();
      expect(tree.query('[data-compose-action="session.status"]')).toBeNull();
      expect(tree.queryAll('[data-catalog-row]')).toHaveLength(3);
    }
    await click(tree.query('[data-actions-reset]')!);
    expect(tree.query('[data-compose-action="session.status"]')).not.toBeNull();
    tree.unmount();
  });

  it('KPI shows loading and statistics failure independently of the list', async () => {
    const pending = (() => new Promise(() => {})) as unknown as FetchLike;
    const loadingTree = render(pending);
    expect(loadingTree.query('[data-kpi-skeleton]')).not.toBeNull();
    loadingTree.unmount();

    const { fetchImpl } = client({ stats: [{ ok: false, status: 503, body: {} }] });
    const tree = render(fetchImpl);
    await settle();
    expect(tree.query('[data-section="kpi"] [data-card-error]')).not.toBeNull();
    expect(tree.query('[data-section="kpi"]')?.textContent).toContain('读不到该会话的调用统计');
    expect(tree.query('[data-trace]')).not.toBeNull();
    expect(tree.query('[data-section="kpi"]')?.textContent).not.toContain('0%');
    tree.unmount();
  });

  it('windows the catalog instead of rendering every action', async () => {
    const actions = Array.from({ length: 60 }, (_, index) => ({
      name: `demo.action.${String(index).padStart(2, '0')}`,
      side: 'host', title: `Action ${index}`,
      args: { type: 'object' }, idempotency: 'pure',
    }));
    const { fetchImpl } = client({
      catalog: [{ ok: true, status: 200, body: { ...CATALOG, actions } }],
    });
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    expect(tree.queryAll('[data-catalog-row]').length).toBeGreaterThan(0);
    expect(tree.queryAll('[data-catalog-row]').length).toBeLessThan(60);
    const scroller = tree.query('[data-catalog-scroll]') as HTMLElement;
    await act(async () => {
      scroller.scrollTop = 900;
      scroller.dispatchEvent(new Event('scroll'));
    });
    await nextFrame();
    expect(tree.query('[data-catalog-row]')?.getAttribute('data-catalog-row')).not.toBe('demo.action.00');
    tree.unmount();
  });

  it('keeps selection, range and outcome across tab remounts and isolates sessions', async () => {
    const { fetchImpl } = client();
    const first = render(fetchImpl);
    await settle();
    const slice = [...first.queryAll('[data-section="latency"] .dsh-invest-executor-context-act-slice')]
      .find((row) => row.textContent?.includes('page.screenshot')) as HTMLElement;
    const actionScroller = first.query('[data-section="actions-events"] .dsh-invest-executor-context-act-card-body') as HTMLElement;
    actionScroller.scrollTop = 120;
    await act(async () => { slice.click(); });
    await settle();
    expect(actionScroller.scrollTop).toBe(0);
    await click(first.query('[data-range="5m"]') as HTMLElement);
    await click(first.query('[data-trace-filter="failed"]') as HTMLElement);
    await click(first.query('[data-panel="directory"]')!);
    await click(first.query('[data-catalog-sort="calls"]') as HTMLElement);
    first.unmount();

    const second = render(fetchImpl);
    await settle();
    expect(second.query('[data-panel="directory"]')?.getAttribute('aria-pressed')).toBe('true');
    await click(second.query('[data-panel="monitor"]')!);
    expect(second.query('[data-action-filter-clear]')).not.toBeNull();
    expect(second.query('[data-range="5m"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(second.query('[data-trace-filter="failed"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(second.query('[data-catalog-sort="calls"]')?.getAttribute('aria-pressed')).toBe('true');
    second.unmount();

    const other = render(fetchImpl, { ...sessionView(), link: { status: 'linked', sessionIds: ['agent-2'] } });
    await settle();
    expect(other.query('[data-action-filter-clear]')).toBeNull();
    expect(other.query('[data-range="all"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(other.query('[data-trace-filter="all"]')?.getAttribute('aria-pressed')).toBe('true');
    other.unmount();
  });

  it('趋势卡可切粒度，耗时卡可展开全部', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-trend-buckets="24"]') as HTMLElement);
    expect(tree.queryAll('[data-trend-chart] button')).toHaveLength(24);
    await click(tree.query('[data-latency-expand]') as HTMLElement);
    expect(tree.query('[data-section="latency"]')?.getAttribute('data-expanded')).toBe('true');
    await click(tree.query('[data-trace-filter="failed"]') as HTMLElement);
    await click(tree.query('[data-actions-reset]') as HTMLElement);
    expect(tree.query('[data-trace-filter="all"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-actions-reset]')).toBeNull();
    tree.unmount();
  });

  it('KPI 成功率可筛动作事件，带回 delta 与 tooltip', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    expect(tree.query('[data-kpi="okRate"]')?.getAttribute('title')).toBeTruthy();
    await click(tree.query('[data-kpi="okRate"]') as HTMLElement);
    await settle();
    expect(tree.query('[data-trace-filter="ok"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.queryAll('[data-section="actions-events"] [data-trace]').every((row) => row.getAttribute('data-outcome') === 'ok')).toBe(true);
    tree.unmount();
  });

  it('动作事件可搜索并按天分组', async () => {
    vi.useFakeTimers();
    const { fetchImpl, calls } = client();
    const tree = render(fetchImpl);
    await settle();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    const traceSearch = tree.query('[data-trace-search]') as HTMLInputElement;
    setValue.call(traceSearch, 'tim');
    await act(async () => { traceSearch.dispatchEvent(new Event('input', { bubbles: true })); });
    setValue.call(traceSearch, 'timeout');
    await act(async () => { traceSearch.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(calls.some(url => url.includes('search='))).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(210); });
    expect(calls.filter(url => url.includes('search='))).toHaveLength(1);
    expect(calls.at(-1)).toContain('search=timeout');
    expect(tree.queryAll('[data-section="actions-events"] [data-trace]')).toHaveLength(1);
    expect(tree.query('[data-section="actions-events"] [data-trace]')?.getAttribute('data-trace')).toBe('page.screenshot');
    tree.unmount();
  });

  it('目录详情可反向筛选动作事件', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    await click(tree.query('[data-catalog-row="page.screenshot"]') as HTMLElement);
    await settle();
    await click(tree.query('[data-catalog-filter]') as HTMLElement);
    expect(tree.query('[data-panel="monitor"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.queryAll('[data-trace]')).toHaveLength(1);
    await settle();
    expect(tree.query('[data-action-filter-clear]')).not.toBeNull();
    expect(tree.queryAll('[data-section="actions-events"] [data-trace]').every((row) => row.getAttribute('data-trace') === 'page.screenshot')).toBe(true);
    tree.unmount();
  });

  it('未绑定会话默认只读 host-only 目录，打开监控后可查看解绑前的历史', async () => {
    const { calls, fetchImpl } = client();
    const view = { ...sessionView(), link: { status: 'none' as const } };
    const tree = render(fetchImpl, view);
    await settle();
    expect(calls.filter((url) => url.includes('/action-catalog'))).toHaveLength(1);
    expect(calls[0]).toBe('/dsh-invest/action-catalog');
    expect(calls.some((url) => url.includes('/action-traces'))).toBe(false);
    expect(tree.query('[data-panel="directory"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-debug-unlinked]')).not.toBeNull();
    await click(tree.query('[data-catalog-row="chart.run_script"]')!);
    expect(tree.query('[data-catalog-filter]')).toBeNull();
    expect(tree.text()).not.toContain('已绑定 agent 会话');
    await click(tree.query('[data-panel="monitor"]')!);
    await settle();
    expect(calls).toContain('/dsh-invest/action-traces?executorSessionId=es_1&limit=100');
    expect(tree.query('[data-caller]')).not.toBeNull();
    tree.unmount();
  });

  it('读取失败可重试；痕迹失败保留旧数据并标 stale', async () => {
    const { fetchImpl } = client({
      catalog: [{ ok: false, status: 503, body: {} }],
      traces: [{ ok: true, status: 200, body: TRACES }, { ok: false, status: 503, body: {} }, { ok: false, status: 503, body: {} }],
    });
    const tree = render(fetchImpl);
    await settle();
    expect(tree.query('[data-card-error]')).not.toBeNull();
    expect(tree.text()).toContain('读不到动作清单');
    expect(tree.text()).not.toContain('没有可展示的动作');
    expect(tree.text()).not.toContain('选择一个动作查看定义');
    await click(tree.query('[data-card-retry]') as HTMLButtonElement);
    await settle();
    expect(tree.query('[data-card-error]')).toBeNull();
    expect(tree.queryAll('[data-trace]').length).toBeGreaterThan(0);
    await click(tree.query('[data-actions-refresh]') as HTMLButtonElement);
    await settle();
    expect(tree.query('[data-stale]')).not.toBeNull();
    expect(tree.queryAll('[data-trace]').length).toBeGreaterThan(0);
    tree.unmount();
  });

  it('搜索可由清除按钮重置', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    const search = tree.query('[data-catalog-search]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(search, 'executor');
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle();
    expect(tree.queryAll('[data-catalog-row]').length).toBe(1);
    await click(tree.query('[data-catalog-clear]') as HTMLButtonElement);
    await settle();
    expect(tree.queryAll('[data-catalog-row]').length).toBeGreaterThan(1);
    tree.unmount();
  });

  it('目录显示命中数，Escape 清空搜索，并按调用排序', async () => {
    const { fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-panel="directory"]')!);
    const search = tree.query('[data-catalog-search]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(search, 'chart');
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle();
    expect(tree.query('[data-section="catalog"]')?.textContent).toContain('1/3');
    await act(async () => {
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();
    expect(search.value).toBe('');
    expect(tree.queryAll('[data-catalog-row]').length).toBeGreaterThan(1);
    await click(tree.query('[data-catalog-sort="calls"]') as HTMLElement);
    expect(tree.query('[data-catalog-sort="calls"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-trace-filter="all"]')?.textContent).toContain('400');
    tree.unmount();
  });

  it('全成功时点「失败」说没有匹配，而不是说没有调用', async () => {
    const okTrace = { at: NOW - 1_000, action: 'chart.run_script', meta: false, outcome: 'ok', ms: 5, argKeys: [] };
    const { fetchImpl } = client({ traces: [
      { ok: true, status: 200, body: { ...TRACES, traces: [okTrace] } },
      { ok: true, status: 200, body: { ...TRACES, traces: [], counts: { total: 1, ok: 1, rejected: 0, failed: 0 } } },
    ] });
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-trace-filter="failed"]')!);
    expect(tree.queryAll('[data-trace]')).toHaveLength(0);
    expect(tree.text()).toContain('没有匹配的调用');
    expect(tree.text()).not.toContain('没有该会话的调用');
    tree.unmount();
  });

  it('首次痕迹读取失败时不说「没有该会话的调用」', async () => {
    const { fetchImpl } = client({ traces: [{ ok: false, status: 503, body: {} }] });
    const tree = render(fetchImpl);
    await settle();
    expect(tree.text()).toContain('读不到该会话的调用痕迹');
    expect(tree.text()).not.toContain('没有该会话的调用');
    tree.unmount();
  });

  it('空会话显示没有持久化调用记录', async () => {
    const { fetchImpl } = client({ traces: [{ ok: true, status: 200, body: { ...TRACES, traces: [], total: 0 } }] });
    const tree = render(fetchImpl);
    await settle();
    expect(tree.text()).toContain('这个会话还没有调用记录');
    tree.unmount();
  });

  it('resets an old cursor on search, outcome and latency picks, then pages within those filters', async () => {
    vi.useFakeTimers();
    const page = (action: string, seq: number, counts?: { total: number; failed: number; rejected: number; ok: number }) => ({
      ok: true, status: 200, body: {
        executorSessionId: 'es_1', traces: [{ ...TRACES.traces[2], seq, action }], counts, nextBeforeSeq: seq,
      },
    });
    const counts = { total: 513, ok: 200, rejected: 13, failed: 300 };
    const { calls, fetchImpl } = client({ traces: [
      page('newer', 1000), page('older', 900), page('off.page', 800, counts), page('off.page', 700, counts),
      page('page.screenshot', 650, counts), page('page.screenshot', 600, counts), page('off.page', 500, counts),
    ] });
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-page-older]')!);
    const input = tree.query('[data-trace-search]') as HTMLInputElement;
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'timeout');
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(210); });
    expect(document.activeElement).toBe(input);
    expect(calls.at(-1)).toContain('&search=timeout');
    expect(calls.at(-1)).not.toContain('Seq=');
    expect(tree.query('[data-trace="off.page"]')).not.toBeNull();
    expect(tree.query('[data-trace-filter="all"]')?.textContent).toContain('513');
    expect(tree.query('[data-trace-filter="failed"]')?.textContent).toContain('300');
    await click(tree.query('[data-trace-filter="failed"]')!);
    expect(calls.at(-1)).toContain('search=timeout&outcome=failed');
    const slice = tree.queryAll('[data-section="latency"] .dsh-invest-executor-context-act-slice')
      .find(row => row.textContent?.includes('page.screenshot'))!;
    await click(slice);
    expect(calls.at(-1)).toContain('search=timeout&action=page.screenshot&outcome=failed');
    expect(tree.query('[data-trace="page.screenshot"]')).not.toBeNull();
    await click(tree.query('[data-page-older]')!);
    expect(calls.at(-1)).toContain('beforeSeq=650&search=timeout&action=page.screenshot&outcome=failed');
    await click(tree.query('[data-action-filter-clear]')!);
    expect(calls.at(-1)).toContain('search=timeout&outcome=failed');
    expect(calls.at(-1)).not.toContain('Seq=');
    expect(calls.filter(url => url.includes('view=stats'))).toHaveLength(1);
    expect(tree.query('[data-kpi="calls"]')?.textContent).toContain('400');
    tree.unmount();
  });

  it('翻页只改事件，四张卡维持全量统计并独立刷新', async () => {
    vi.useFakeTimers();
    const page = (seq: number, cursors: { nextBeforeSeq?: number; nextAfterSeq?: number }) => ({
      ok: true, status: 200, body: {
        executorSessionId: 'es_1', traces: [{ ...TRACES.traces[0], seq, action: 'call.' + seq }], ...cursors,
      },
    });
    const { calls, fetchImpl } = client({ traces: [
      page(20, { nextBeforeSeq: 20 }), page(19, { nextBeforeSeq: 19, nextAfterSeq: 19 }),
      page(20, { nextBeforeSeq: 20 }), page(23, { nextBeforeSeq: 23 }), page(24, { nextBeforeSeq: 24 }),
    ] });
    const tree = render(fetchImpl);
    await settle();
    const cards = () => ['kpi', 'trend', 'latency', 'stats'].map(section =>
      tree.query('[data-section="' + section + '"]')!.textContent);
    const original = cards();
    for (const text of original) expect(text).toContain('400');
    expect(tree.query('[data-section="actions-events"] [data-page-older]')).not.toBeNull();
    await click(tree.query('[data-page-older]')!);
    await settle();
    expect(calls.at(-1)).toContain('beforeSeq=20');
    expect(tree.query('[data-trace="call.20"]')).toBeNull();
    expect(tree.query('[data-trace="call.19"]')).not.toBeNull();
    expect(cards()).toEqual(original);
    expect(calls.filter(url => url.includes('view=stats'))).toHaveLength(1);
    const paused = calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(calls.slice(paused)).toHaveLength(2);
    expect(calls.slice(paused).every(url => url.includes('view=stats') && !url.includes('Seq'))).toBe(true);
    expect(tree.query('[data-trace="call.19"]')).not.toBeNull();
    await click(tree.query('[data-page-newer]')!);
    await settle();
    expect(calls.at(-1)).toContain('afterSeq=19');
    await click(tree.query('[data-page-latest]')!);
    await settle();
    expect(tree.query('[data-trace="call.23"]')).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(tree.query('[data-trace="call.24"]')).not.toBeNull();
    tree.unmount();
  });

  it('时间范围变化重置事件游标，查询新的统计及上一窗口，旧页错误不覆盖统计', async () => {
    const { calls, fetchImpl } = client({
      traces: [
        { ok: true, status: 200, body: { ...TRACES, nextBeforeSeq: 90 } },
        { ok: false, status: 503, body: {} },
      ],
      stats: [
        { ok: true, status: 200, body: SUMMARY },
        { ok: true, status: 200, body: { ...SUMMARY, statistics: { ...SUMMARY.statistics,
          current: { ...SUMMARY.statistics.current, total: 250 }, previous: { ...SUMMARY.statistics.current, total: 200 },
        } } },
      ],
    });
    const tree = render(fetchImpl);
    await settle();
    await click(tree.query('[data-page-older]')!);
    await settle();
    expect(tree.query('[data-section="actions-events"] [data-card-error]')).not.toBeNull();
    expect(tree.query('[data-kpi="calls"]')?.textContent).toContain('400');
    await click(tree.query('[data-range="5m"]')!);
    await settle();
    expect(calls.slice(-2).every(url => url.includes('range=5m') && !url.includes('Seq='))).toBe(true);
    expect(tree.query('[data-kpi="calls"]')?.textContent).toContain('250');
    expect(tree.query('[data-kpi="calls"]')?.textContent).toContain('+25%');
    tree.unmount();
  });

  it('痕迹每 5 秒轮询，卸载后停', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    const before = calls.filter((url) => url.includes('/action-traces')).length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(calls.filter((url) => url.includes('/action-traces')).length).toBe(before + 2);
    tree.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(calls.filter((url) => url.includes('/action-traces')).length).toBe(before + 2);
  });

  it('切换 Agent 隔离请求、痕迹和筛选，解绑后回退到仍关联的会话', async () => {
    const { calls, fetchImpl } = client({ traces: [
      { ok: true, status: 200, body: TRACES },
      { ok: true, status: 200, body: TRACES },
      { ok: true, status: 200, body: TRACES },
      { ok: false, status: 503, body: {} },
    ] });
    const view = { ...sessionView(), link: { status: 'linked' as const, sessionIds: ['agent-1', 'agent-2'] } };
    const tree = render(fetchImpl, view);
    await settle();
    await click(tree.query('[data-agent="agent-1"]')!);
    await settle();
    await click(tree.query('[data-range="5m"]')!);
    expect(tree.query('[data-trace]')).not.toBeNull();
    await click(tree.query('[data-agent="agent-2"]')!);
    await settle();
    expect(calls).toContain('/dsh-invest/action-catalog?sessionId=agent-2');
    expect(calls.some(url => url.includes('/action-traces?sessionId=agent-2'))).toBe(true);
    expect(tree.query('[data-range="all"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-card-retry]')).not.toBeNull();
    expect(tree.query('[data-trace]')).toBeNull();
    expect(tree.query('[data-stale]')).toBeNull();
    expect(tree.query('[data-section="stats"]')?.textContent).toContain('Binance Perp');
    tree.unmount();

    const restored = render(fetchImpl, view);
    await settle();
    expect(restored.query('[data-agent="agent-2"]')?.getAttribute('aria-pressed')).toBe('true');
    restored.rerender(
      <ActionsTab view={sessionView()} selectedAccountIds={[]} hub={createLocaleHub('zh')} fetchImpl={fetchImpl} />,
    );
    await settle();
    expect(restored.query('[data-range="5m"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(calls.at(-1)).toContain('sessionId=agent-1');
    restored.unmount();
  });

  it('默认汇总同名 Agent 和策略，切换时重新读取且各自保留筛选', async () => {
    const agent = { ...TRACES.traces[0], sessionId: 'agent-1', action: 'executor.read_market' };
    const strategy = { ...TRACES.traces[1], strategySessionId: 'agent-1', action: 'executor.submit' };
    const replies = [[strategy, agent], [strategy, agent], [strategy], [agent], [strategy, agent]].map(traces => ({
      ok: true, status: 200, body: { ...TRACES, traces, total: traces.length },
    }));
    const { calls, fetchImpl } = client({ traces: replies });
    const tree = render(fetchImpl, { ...sessionView(), strategies: [
      { kind: 'strategy', strategyId: 'alpha', version: '1', strategySessionId: 'agent-1', expectedMode: 'paper' },
    ] });
    await settle();
    expect(tree.query('[data-all-callers]')?.getAttribute('aria-pressed')).toBe('true');
    expect(calls).toContain('/dsh-invest/action-traces?executorSessionId=es_1&limit=100');
    expect(tree.queryAll('[data-caller]').map(row => row.getAttribute('data-caller'))).toEqual(['策略 · agent-1', 'Agent · agent-1']);
    await click(tree.query('[data-range="5m"]')!);
    await click(tree.query('[data-strategy="agent-1"]')!);
    await settle();
    expect(calls).toContain('/dsh-invest/action-traces?strategySessionId=agent-1&executorSessionId=es_1&limit=100');
    expect(tree.queryAll('[data-trace]')).toHaveLength(1);
    expect(tree.query('[data-range="all"]')?.getAttribute('aria-pressed')).toBe('true');
    await click(tree.query('[data-trace-row]')!);
    expect(tree.query('[data-trace-args]')?.textContent).toContain('策略 · agent-1');
    await click(tree.query('[data-agent="agent-1"]')!);
    await settle();
    expect(calls).toContain('/dsh-invest/action-traces?sessionId=agent-1&executorSessionId=es_1&limit=100');
    expect(tree.query('[data-trace="executor.submit"]')).toBeNull();
    await click(tree.query('[data-all-callers]')!);
    await settle();
    expect(tree.query('[data-range="5m"]')?.getAttribute('aria-pressed')).toBe('true');
    tree.unmount();
  });

  it('只有策略绑定时也能监控，策略 ID 不用于 Agent 目录', async () => {
    const { calls, fetchImpl } = client();
    const tree = render(fetchImpl, { ...sessionView(), link: { status: 'none' }, strategies: [
      { kind: 'strategy', strategyId: 'trend', version: '1', strategySessionId: 's-1', expectedMode: 'paper' },
    ] });
    await settle();
    expect(calls).toContain('/dsh-invest/action-catalog');
    expect(calls).toContain('/dsh-invest/action-traces?strategySessionId=s-1&executorSessionId=es_1&limit=100');
    expect(tree.query('[data-debug-unlinked]')).toBeNull();
    expect(tree.query('[data-strategy="s-1"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(tree.query('[data-panel="monitor"]')?.getAttribute('aria-pressed')).toBe('true');
    tree.unmount();
  });

  it('展开策略绑定显示实例和版本，不改变 Agent 取数范围', async () => {
    const { calls, fetchImpl } = client();
    const tree = render(fetchImpl, { ...sessionView(), strategies: [
      { kind: 'strategy', strategyId: 'momentum', version: '1.2', strategySessionId: 'momentum-paper', expectedMode: 'paper' },
    ] });
    await settle();
    const toggle = tree.query('.dsh-invest-executor-context-act-strategy-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(tree.text()).toContain('momentum-paper');
    expect(tree.text()).toContain('1.2');
    expect(calls).toHaveLength(3);
    tree.unmount();
  });

  it('会话切换后按新 session 重新取数', async () => {
    const { calls, fetchImpl } = client();
    const tree = render(fetchImpl);
    await settle();
    tree.rerender(
      <ActionsTab
        view={{ ...sessionView(), link: { status: 'linked', sessionIds: ['agent-2'] } }}
        selectedAccountIds={[]}
        hub={createLocaleHub('zh')}
        fetchImpl={fetchImpl}
      />,
    );
    await settle();
    expect(calls.some((url) => url.includes('sessionId=agent-2'))).toBe(true);
    tree.unmount();
  });
});
