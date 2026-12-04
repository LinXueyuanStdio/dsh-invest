import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { ScheduleApi } from '../../src/client/api.ts';
import { SchedulePage } from '../../src/client/components/schedule-page.tsx';
import { createLocaleSource, DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import { ScheduleStore } from '../../src/client/store.ts';
import type { ScheduleTaskView } from '../../src/shared/schedule.ts';
import { ACTIVE, DECLARED, PAUSED, fakeApi } from './fixtures.ts';
import { flush, mount, settle } from './kit.ts';

function page(api: ScheduleApi) {
  const store = new ScheduleStore(api);
  const localeSource = createLocaleSource();
  const opened: string[] = [];
  const seeds: Array<{ title: string; handler: string; expression: string } | null> = [];
  return {
    store,
    opened,
    seeds,
    element: createElement(SchedulePage, {
      params: {},
      back: () => undefined,
      t: (key: string) => key,
      store,
      localeSource,
      onOpenTask: (task) => { opened.push(`task:${task.id}`); },
      onOpenDeclared: (one) => { opened.push(`declared:${one.id}`); },
      onNewTask: (seed) => { seeds.push(seed ?? null); },
    }),
  };
}

describe('自动化任务列表页', () => {
  it('全局任务也在列表里', async () => {
    const { api } = fakeApi([{ ...ACTIVE, id: 'task-global', workspace: undefined }]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    await settle();
    expect(mounted.query('[data-testid="schedule-row-task-global"]')).not.toBeNull();
    mounted.unmount();
    store.dispose();
  });

  it('绑定会话的任务在行内显示标记', async () => {
    const { api } = fakeApi([{ ...ACTIVE, sessionId: 'sess-1' }]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    await settle();
    expect(mounted.text()).toContain('Session sess-1');
    mounted.unmount();
    store.dispose();
  });

  it('任务存储未就绪时说明原因，不显示首次使用空态', async () => {
    const { api } = fakeApi([]);
    const storageDown: ScheduleApi = {
      ...api,
      list: async () => ({ ok: true as const, value: { tasks: [], handlers: [], declared: [DECLARED], storage: false } }),
    };
    const { store, element } = page(storageDown);
    await store.refresh();
    const mounted = mount(element);
    await settle();
    const text = mounted.text();
    expect(text).toContain('Task storage is not ready');
    expect(mounted.query('[data-testid="schedule-empty"]')).toBeNull();
    mounted.unmount();
    store.dispose();
  });


  it('中英字典键位一致且都非空', () => {
    expect(Object.keys(DICT_EN).sort()).toEqual(Object.keys(DICT_ZH).sort());
    for (const value of Object.values(DICT_EN)) expect(value.trim()).not.toBe('');
  });

  it('页头复用核心 PageHeader:图标返回键 + 标题 + 新建动作', async () => {
    const { api } = fakeApi([]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    const header = mounted.query('.dsh-invest-page-header');
    expect(header).not.toBeNull();
    const back = header?.querySelector('.dsh-invest-page-back');
    expect(back?.getAttribute('aria-label')).toBe('pageStack.back');
    expect(header?.querySelector('.dsh-invest-page-title')?.textContent).toBe('Scheduled tasks');
    expect(header?.querySelector('.dsh-invest-page-actions button')?.textContent).toBe('New');
    mounted.unmount();
    store.dispose();
  });

  it('列表显示状态、下次触发与宿主页实验开关', async () => {
    const { api } = fakeApi([ACTIVE, PAUSED]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    const text = mounted.text();
    expect(text).toContain('Open check');
    expect(text).toContain('Active');
    expect(text).toContain('09:20');
    expect(text).toContain('Show on the Host scheduled tasks page');
    expect(text).toContain('Experimental');
    const toggle = mounted.query('[role="switch"]');
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    mounted.unmount();
    store.dispose();
  });

  it('切换到全部后显示暂停任务', async () => {
    const { api } = fakeApi([ACTIVE, PAUSED]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    const all = mounted.queryAll('.dsh-invest-schedule-filter').find((one) => one.textContent?.startsWith('All'));
    await flush(() => { all?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.text()).toContain('Close review');
    mounted.unmount();
    store.dispose();
  });

  it('内置任务单独成节,点一行交给详情页', async () => {
    const { api } = fakeApi([], { declared: [DECLARED] });
    const { store, element, opened } = page(api);
    await store.refresh();
    const mounted = mount(element);
    expect(mounted.text()).toContain('Built in');
    expect(mounted.text()).toContain('Catalog refresh');
    expect(mounted.text()).toContain('2 items');
    const row = mounted.query('[data-testid="schedule-row-core:catalog:refresh"]') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    expect(opened).toContain('declared:core:catalog:refresh');
    mounted.unmount();
    store.dispose();
  });

  it('点任务行打开详情页', async () => {
    const { api } = fakeApi([ACTIVE]);
    const { store, element, opened } = page(api);
    await store.refresh();
    const mounted = mount(element);
    const row = mounted.query('[data-testid="schedule-row-task-1"]') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    expect(opened).toEqual(['task:task-1']);
    mounted.unmount();
    store.dispose();
  });

  it('空态的三个推荐项带着初始规则进编辑器', async () => {
    const { api } = fakeApi([]);
    const { store, element, seeds } = page(api);
    await store.refresh();
    const mounted = mount(element);
    expect(mounted.text()).toContain('Pre-open check');
    expect(mounted.text()).toContain('Close review');
    expect(mounted.text()).toContain('Watchlist alert');
    const use = mounted.query('[data-testid="schedule-recommendation-open"] button') as HTMLElement | null;
    await flush(() => { use?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(seeds[0]).toEqual({
      title: 'Pre-open check',
      handler: 'executor.tick',
      expression: '20 9 * * 1-5',
    });
    mounted.unmount();
    store.dispose();
  });

  it('列表按下次触发排,只有最近的一行用强调色标记', async () => {
    const later: ScheduleTaskView = { ...ACTIVE, id: 'task-3', title: 'Weekly sync', nextAt: new Date(2026, 11, 5, 10, 0).toISOString() };
    const { api } = fakeApi([later, PAUSED, ACTIVE]);
    const { store, element } = page(api);
    await store.refresh();
    const mounted = mount(element);
    const all = mounted.queryAll('.dsh-invest-schedule-filter').find((one) => one.textContent?.startsWith('All'));
    await flush(() => { all?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    const rows = mounted.queryAll('.dsh-invest-schedule-row');
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'schedule-row-task-1',
      'schedule-row-task-3',
      'schedule-row-task-2',
    ]);
    expect(rows[0]?.getAttribute('data-state')).toBe('next');
    expect(rows[1]?.getAttribute('data-state')).toBe('active');
    expect(rows[2]?.getAttribute('data-state')).toBe('paused');
    mounted.unmount();
    store.dispose();
  });
});
