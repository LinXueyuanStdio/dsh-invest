import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientCtx, InvestDataApi, InvestSceneApi } from 'dsh-invest/client/service';
import { createPages } from '../../dsh-invest/src/client/invest/pages.ts';
import { apply, CalendarView } from '../src/client/index.tsx';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const date = '2026-12-31';
const stock = { ticker: '600001', name: '新禾科技', date };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(date + 'T15:59:59Z'));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function harness() {
  const pages = createPages();
  const handlers = new Map<string, Parameters<InvestSceneApi['subscribe']>>();
  const refresh = vi.fn();
  const subscribe = vi.fn<InvestSceneApi['subscribe']>((...args) => {
    handlers.set(args[0], args);
    return () => { handlers.delete(args[0]); };
  });
  const data = { scene: { subscribe, peek: vi.fn(), refresh } } as unknown as InvestDataApi;
  const stops: (() => void)[] = [];
  const tabs = new Map<string, ComponentType<{ active: boolean }>>();
  const services = new Map<string, unknown>([['invest', { pages, data, features: ['datasets'] }]]);
  const ctx: ClientCtx = {
    effect(fn) { const stop = fn(); if (stop) stops.push(stop); },
    get: key => services.get(key),
    inject(keys, fn) {
      if (!keys.every(key => services.has(key))) return;
      const stop = fn({ get: key => services.get(key) });
      if (stop) stops.push(stop);
    },
    slots: {
      inject(slot, fn) {
        expect(slot).toBe('dsh-invest-home.tabs');
        return fn() ?? (() => {});
      },
      entries: () => [...tabs.keys()].map(id => ({ options: { id } })),
      register(spec, component) {
        const id = String(spec.id);
        if (tabs.has(id)) throw new Error('duplicate tab');
        tabs.set(id, component as ComponentType<{ active: boolean }>);
        return () => { tabs.delete(id); };
      },
    },
  };
  function emit(kind: string, rows: unknown[]) {
    handlers.get('calendar:' + kind)![2]({ data: { rows }, asOf: Date.now() });
  }
  const dispose = () => stops.reverse().forEach(stop => stop());
  return { ctx, data, tabs, handlers, pages, services, emit, dispose, subscribe, refresh };
}

it('首页缺席时直接压栈，按入口参数筛选，能打开标的并从页头返回', () => {
  const h = harness();
  h.pages.register({ kind: 'instrument', component: () => null });
  apply(h.ctx);
  expect(h.tabs.size).toBe(0);
  const params = { category: 'lockup', date, search: '600001' };
  h.pages.open({ kind: 'calendar', params });
  expect(h.pages.top()?.title).toBe('投资日历');
  const page = h.pages.registration('calendar')!;
  act(() => root.render(createElement(page.component, {
    params, back: h.pages.back, t: () => '返回', locale: 'zh',
  })));
  act(() => {
    expect([...h.handlers.keys()]).toEqual(['calendar:lockup']);
    h.emit('lockup', [stock, { ...stock, ticker: '600002' }, { ...stock, date: '2027-01-01' }]);
  });
  expect(host.querySelectorAll('li')).toHaveLength(1);
  act(() => host.querySelector<HTMLButtonElement>('li button')!.click());
  expect(h.pages.top()).toMatchObject({ kind: 'instrument', params: { name: stock.name, ticker: stock.ticker } });
  h.pages.back();
  act(() => host.querySelector<HTMLButtonElement>('header button')!.click());
  expect(h.pages.top()).toBeUndefined();
  h.dispose();
  expect(h.pages.registration('calendar')).toBeUndefined();
});

it('首页重复挂载不重复占位，隐藏时不订阅，恢复后只接收当前订阅的帧', () => {
  const h = harness();
  h.services.set('investHome', {});
  apply(h.ctx);
  apply(h.ctx);
  const Tab = h.tabs.get('calendar')!;
  act(() => root.render(<Tab active={false} />));
  expect(h.handlers.size).toBe(0);
  act(() => root.render(<Tab active />));
  expect([...h.handlers.keys()]).toEqual(['calendar:ipo', 'calendar:lockup', 'calendar:macro', 'calendar:hk-ipo', 'calendar:fund']);
  const old = h.handlers.get('calendar:lockup')!;
  act(() => root.render(<Tab active={false} />));
  expect(h.handlers.size).toBe(0);
  act(() => root.render(<Tab active />));
  act(() => old[2]({ data: { rows: [stock] }, asOf: 0 }));
  expect(host.querySelector('li')).toBeNull();
  act(() => h.emit('lockup', [stock]));
  expect(host.querySelector('li')?.textContent).toContain(stock.name);
  act(() => vi.advanceTimersByTime(1100));
  expect(host.querySelector('li')).toBeNull();
  expect(host.querySelector('[aria-current=date]')?.getAttribute('aria-label')).toContain('2027-01-01');
  expect(h.handlers.get('calendar:ipo')?.[1]).toMatchObject({ from: '2026-12-02' });
  h.dispose();
  expect(h.tabs.size).toBe(0);
});

it('冷开先订阅，镜像就绪后补上旧值，实时帧覆盖旧值', async () => {
  const h = harness();
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const data = { ...h.data, ready: () => ready };
  const peek = vi.mocked(data.scene.peek);
  act(() => root.render(<CalendarView data={data} initial={{ category: 'lockup' }} />));
  expect(h.handlers.size).toBe(1);
  expect(peek).toHaveBeenCalledTimes(1);
  peek.mockReturnValue({ data: { rows: [stock] }, asOf: 10, stale: true });
  await act(async () => release());
  expect(host.textContent).toContain(stock.name);
  expect(host.textContent).toContain('显示上次数据');
  act(() => h.emit('lockup', [{ ...stock, name: '实时' }]));
  expect(host.textContent).toContain('实时');
  expect(host.querySelector('.dsh-invest-cal-note')).toBeNull();
});

it('镜像晚到不覆盖实时帧，不再回读已切走的周', async () => {
  const h = harness();
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const data = { ...h.data, ready: () => ready };
  const peek = vi.mocked(data.scene.peek);
  act(() => root.render(<CalendarView data={data} initial={{ category: 'macro' }} />));
  click('[aria-label="上一周"]');
  act(() => h.emit('macro', [{ event: '先到实时帧', date: '2026-12-28' }]));
  peek.mockClear().mockReturnValue({ data: { rows: [] }, asOf: 1, stale: true });
  await act(async () => release());
  expect(peek).not.toHaveBeenCalled();
  expect(host.textContent).toContain('先到实时帧');
});

it('旧形状与禁用的持久层都不影响订阅，切源后拒绝旧推送', async () => {
  const first = harness();
  const second = harness();
  const data = { ...first.data, ready: async () => { throw new Error('disabled'); } };
  vi.mocked(data.scene.peek).mockReturnValue({ asOf: 1, data: { rows: [{ name: '坏快照' }] } });
  const initial = { category: 'lockup' } as const;
  await act(async () => root.render(<CalendarView data={data} initial={initial} />));
  expect(host.textContent).not.toContain('坏快照');
  const previous = first.handlers.get('calendar:lockup')!;
  act(() => first.emit('lockup', [stock]));
  expect(host.textContent).toContain(stock.name);
  act(() => root.render(<CalendarView data={second.data} initial={initial} />));
  expect(first.handlers.size).toBe(0);
  expect(host.textContent).not.toContain(stock.name);
  act(() => {
    second.emit('lockup', [{ ...stock, name: '新来源' }]);
    previous[2]({ asOf: Date.now() + 1, data: { rows: [stock] } });
    second.handlers.get('calendar:lockup')![2]({ stale: true, asOf: 1, data: { rows: [] } });
  });
  expect(host.textContent).toContain('新来源');
  expect(host.textContent).not.toContain(stock.name);
});

it('首帧超时可单独重试，断线保留数据并允许后续恢复', () => {
  const h = harness();
  vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
  act(() => root.render(<CalendarView data={h.data} locale="en" />));
  const status = () => host.querySelector('[role=status]')!.textContent;
  expect(status()).toContain('Loading');
  act(() => {
    h.emit('ipo', []);
    h.emit('macro', [{ event: 'PMI', date: '2027-01-01' }]);
    vi.advanceTimersByTime(12_000);
  });
  expect(status()).toContain('Lock-ups · Unavailable');
  expect(host.querySelector('li')?.textContent).toContain('PMI');
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Retry Lock-ups"]')!.click());
  expect(h.subscribe.mock.calls.filter(([id]) => id === 'calendar:lockup')).toHaveLength(2);
  expect(h.subscribe.mock.calls.filter(([id]) => id === 'calendar:macro')).toHaveLength(1);
  expect(h.refresh).toHaveBeenCalledWith('calendar:lockup', { from: '2027-01-01', days: 90, limit: 1000 });
  act(() => {
    h.emit('lockup', []);
    h.handlers.get('calendar:macro')![4]?.('down');
  });
  expect(status()).toContain('Showing last data');
  expect(host.querySelector('li')?.textContent).toContain('PMI');
  act(() => h.emit('macro', []));
  expect(status()).toContain('No events');
  act(() => root.render(null));
  expect(h.handlers.size).toBe(0);
});

it('新股分类包含港股，基金和发行编号都不作为 A 股代码打开', () => {
  const h = harness();
  h.pages.register({ kind: 'instrument', component: () => null });
  act(() => root.render(<CalendarView data={h.data} pages={h.pages} initial={{ category: 'ipo' }} />));
  act(() => {
    h.emit('ipo', [{ ...stock, listingDate: date }]);
    h.emit('hk-ipo', [{ issueCode: 'HK6157', name: '海洋科技', closeDate: date,
      listingDate: '2027-01-01', price: '3.92–5.07' }]);
  });
  expect(host.querySelectorAll('li')).toHaveLength(3);
  expect(host.querySelectorAll('li button')).toHaveLength(1);
  expect(host.textContent).toContain('港股认购截止');
  expect(host.textContent).toContain('港股上市');
  expect(host.textContent).toContain('HK$3.92–5.07');
  act(() => host.querySelector<HTMLButtonElement>('[data-category=fund]')!.click());
  act(() => h.emit('fund', [{ code: '025480.OF', startDate: date, endDate: '2027-01-03' }]));
  expect(host.querySelectorAll('li')).toHaveLength(2);
  expect(host.textContent).toContain('025480.OF');
  expect(host.querySelector('li button')).toBeNull();
});

it('首页只向对应的来源传递过期提示与重试，新帧恢复后撤下', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} SceneSource={({ scene, status }) =>
    <span data-scene={scene}>{status && <button onClick={status.retry}>{status.label}</button>}</span>} />));
  const scene = 'calendar:lockup';
  const current = h.handlers.get(scene)!;
  const button = () => host.querySelector<HTMLButtonElement>('[data-scene="calendar:lockup"] button');
  act(() => current[2]({ data: { rows: [] }, stale: true, asOf: Date.now() }));
  expect(button()?.textContent).toBe('旧数据');
  expect(host.querySelector('.dsh-invest-cal-note')).toBeNull();
  act(() => button()!.click());
  expect(h.refresh).toHaveBeenCalledOnce();
  expect(h.refresh).toHaveBeenCalledWith(scene, current[1]);
  act(() => h.handlers.get(scene)![2]({ data: { rows: [] }, asOf: Date.now() }));
  expect(button()).toBeNull();
});

it('首页来源入口跟随查询参数，未配置仍可筛选，原订阅恢复后显示实际来源', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} SceneSource={props =>
    <span data-scene={props.scene} data-params={JSON.stringify(props.params)}>
      {props.unconfigured ? '需要 Key' : props.source}
    </span>} />));
  const node = (id: string) => host.querySelector('[data-scene="calendar:' + id + '"]');
  expect(JSON.parse(node('lockup')!.getAttribute('data-params')!)).toEqual(h.handlers.get('calendar:lockup')![1]);
  const fund = h.handlers.get('calendar:fund')!;
  act(() => {
    fund[3]?.({ code: 'unconfigured', message: '', retryable: false });
    fund[4]?.('down');
  });
  expect(node('fund')?.textContent).toContain('需要 Key');
  act(() => host.querySelector<HTMLButtonElement>('[data-category=fund]')!.click());
  expect(node('lockup')).toBeNull();
  expect(h.handlers.get('calendar:fund')).toBe(fund);
  act(() => fund[2]({ data: { rows: [] }, asOf: Date.now(), source: 'ths:api-fund-calendar' }));
  expect(node('fund')?.textContent).toBe('ths:api-fund-calendar');
});

it('可选源未配置时不打扰已有分类，部分响应保留可用记录并提示', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} />));
  act(() => {
    for (const key of ['hk-ipo', 'fund']) {
      h.handlers.get('calendar:' + key)![3]?.({ code: 'unconfigured', message: '', retryable: false });
    }
    h.handlers.get('calendar:ipo')![2]({ data: { rows: [{ ...stock, applyDate: date, subscriptionCode: '730001' }],
      partial: true }, asOf: Date.now() });
  });
  expect(host.textContent).not.toContain('未接入数据源');
  expect(host.querySelector('[data-category=fund]')).toBeNull();
  expect(host.textContent).toContain('仅显示部分记录');
  expect(host.textContent).toContain('申购代码 730001');
});

it('同日大批基金按阶段收起，日期仍计入所有份额', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} initial={{ category: 'fund' }} />));
  act(() => h.emit('fund', Array.from({ length: 6 }, (_, i) => ({
    code: '02548' + i + '.OF', startDate: date, endDate: '2027-01-03',
  }))));
  expect(host.querySelectorAll('details')).toHaveLength(2);
  expect(host.querySelector('summary')?.textContent).toContain('基金开募 · 6');
  expect(host.querySelector('[aria-current=date]')?.getAttribute('aria-label')).toContain('6 项');
  const batch = host.querySelector('details')!;
  act(() => batch.querySelector('summary')!.click());
  expect(batch.open).toBe(true);
  expect(batch.querySelectorAll('span')).toHaveLength(6);
});

function click(selector: string) {
  act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
}

it('翻周重订财经和解禁窗口，过期帧不回填，今天恢复默认周', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} />));
  const old = h.handlers.get('calendar:macro')!;
  click('[aria-label="上一周"]');
  expect(h.handlers.get('calendar:macro')![1]).toMatchObject({ from: '2026-12-24' });
  expect(h.handlers.get('calendar:ipo')![1]).toMatchObject({ from: '2026-11-24' });
  expect(h.handlers.get('calendar:lockup')![1]).toMatchObject({ from: '2026-12-24', days: 6 });
  act(() => old[2]({ data: { rows: [{ event: '旧窗口', date: '2026-12-28' }] }, asOf: 0 }));
  expect(host.querySelector('li')).toBeNull();
  act(() => h.emit('macro', [{ event: '上周数据', date: '2026-12-28' }]));
  expect(host.textContent).toContain('上周数据');
  click('[aria-label="下一周"]');
  click('[aria-label="下一周"]');
  expect(h.handlers.get('calendar:macro')![1]).toMatchObject({ from: '2027-01-07' });
  expect(host.textContent).not.toContain('上周数据');
  click('[aria-label="回到今天"]');
  expect(h.handlers.get('calendar:macro')![1]).toMatchObject({ from: date });
  expect(host.querySelector('[aria-current=date]')).not.toBeNull();
});

it('从解禁卡打开完整 90 天，选日、翻周、搜索共享同一窗口', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} initial={{ category: 'lockup', range: '90d', search: '600001' }} />));
  expect(h.handlers.get('calendar:lockup')![1]).toEqual({ from: date, days: 90, limit: 1000 });
  act(() => h.emit('lockup', [stock, { ...stock, date: '2027-03-31' }, { ...stock, date: '2027-04-01' },
    { ...stock, ticker: '600002' }]));
  expect(host.querySelectorAll('li')).toHaveLength(2);
  click('.dsh-invest-cal-toggle');
  click('[aria-label="下个月"]');
  click('[aria-label="下个月"]');
  click('[aria-label="下个月"]');
  click('[aria-label="2027-03-31"]');
  expect(host.querySelector('.dsh-invest-cal-month')).toBeNull();
  expect(host.querySelector('h3 time')?.getAttribute('datetime')).toBe('2027-03-31');
  expect(host.querySelectorAll('li')).toHaveLength(1);
  click('[aria-label="上一周"]');
  expect(host.querySelectorAll('li')).toHaveLength(0);
  expect(host.querySelector('input')?.value).toBe('600001');
  expect(h.subscribe.mock.calls.length).toBe(1);
});

it('页面指定历史日期可以直接打开，月历可跨年并用 Escape 关闭', () => {
  const h = harness();
  act(() => root.render(<CalendarView data={h.data} initial={{ category: 'macro', date: '2025-01-02' }} />));
  act(() => h.emit('macro', [{ event: 'PMI', date: '2025-01-02' }, { event: 'CPI', date: '2025-01-03' }]));
  expect(host.querySelectorAll('li')).toHaveLength(1);
  expect(host.textContent).toContain('PMI');
  click('.dsh-invest-cal-toggle');
  act(() => host.querySelector('.dsh-invest-cal-month [tabindex="0"]')!
    .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' })));
  expect(document.activeElement?.getAttribute('aria-label')).toBe('2024-12-26');
  expect(host.querySelector('[aria-label="2024-12-01"]')).not.toBeNull();
  act(() => host.querySelector('.dsh-invest-cal-month button')!
    .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })));
  expect(host.querySelector('.dsh-invest-cal-month')).toBeNull();
  expect(document.activeElement).toBe(host.querySelector('.dsh-invest-cal-toggle'));
});
