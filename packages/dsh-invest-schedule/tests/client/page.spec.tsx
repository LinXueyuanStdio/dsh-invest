import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { ScheduleApi } from '../../src/client/api.ts';
import { SchedulePage } from '../../src/client/components/schedule-page.tsx';
import { createLocaleSource, DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import { ScheduleStore } from '../../src/client/store.ts';
import type { CreateScheduleInput, ScheduleHandlerInfo, ScheduleTaskView } from '../../src/shared/schedule.ts';
import type { DeclaredScheduleDetail, DeclaredScheduleSummary } from '../../src/shared/declared.ts';
import { flush, mount, settle } from './kit.ts';

const HANDLERS: readonly ScheduleHandlerInfo[] = [
  { id: 'executor.tick', label: 'Executor tick' },
  { id: 'market.alert', label: 'Market alert' },
  { id: 'review.judge', label: 'Review judgement' },
  { id: 'event.remind', label: 'Event reminder' },
];

const ACTIVE: ScheduleTaskView = {
  id: 'task-1',
  title: 'Open check',
  handler: 'executor.tick',
  payload: {},
  workspace: '/tmp/ws',
  timing: { kind: 'cron', expression: '20 9 * * 1-5', timeZone: 'Asia/Shanghai' },
  scheduledAt: '2026-11-30T01:20:00.000Z',
  status: 'active',
  failures: 0,
  nextAt: '2026-11-30T01:20:00.000Z',
  createdAt: '2026-11-28T00:00:00.000Z',
  updatedAt: '2026-11-28T00:00:00.000Z',
};

const PAUSED: ScheduleTaskView = {
  ...ACTIVE,
  id: 'task-2',
  title: 'Close review',
  handler: 'review.judge',
  status: 'paused',
  nextAt: undefined,
};

const DECLARED: DeclaredScheduleSummary = {
  id: 'core:catalog:refresh',
  owner: 'dsh-invest',
  title: { zh: '目录自动更新', en: 'Catalog refresh' },
  cadence: { zh: '按市场节奏', en: 'Per market cadence' },
  status: 'active',
  nextAt: '2026-11-30T12:00:00.000Z',
  lastRun: { at: '2026-11-30T11:00:00.000Z', ok: true },
  childrenCount: 2,
};

const DECLARED_DETAIL: DeclaredScheduleDetail = {
  declaration: DECLARED,
  children: [
    { id: 'slot-1', title: { zh: 'SSE · equity', en: 'SSE · equity' }, status: 'active', nextAt: '2026-11-30T12:00:00.000Z' },
    { id: 'slot-2', title: { zh: 'SSE · etf', en: 'SSE · etf' }, status: 'error', lastRun: { at: '2026-11-30T11:00:00.000Z', ok: false, error: 'upstream 429' } },
  ],
};

function fakeApi(
  tasks: readonly ScheduleTaskView[],
  declared: readonly DeclaredScheduleSummary[] = [],
): { api: ScheduleApi; calls: string[]; created: CreateScheduleInput[] } {
  const calls: string[] = [];
  const created: CreateScheduleInput[] = [];
  const api: ScheduleApi = {
    async list() {
      return { ok: true, value: { tasks, handlers: HANDLERS, declared } };
    },
    async detail(id) {
      calls.push(`detail:${id}`);
      const task = tasks.find((one) => one.id === id);
      return task === undefined
        ? { ok: false as const, code: 'not-found', message: 'missing' }
        : { ok: true as const, value: { task, runs: [] } };
    },
    async declaredDetail(id) {
      calls.push(`declared:${id}`);
      return { ok: true, value: DECLARED_DETAIL };
    },
    async create(input) {
      calls.push('create');
      created.push(input);
      return {
        ok: true as const,
        value: {
          ...ACTIVE,
          id: 'task-new',
          title: input.title,
          handler: input.handler,
          workspace: input.workspace,
          timing: { kind: 'cron' as const, expression: '20 9 * * *', timeZone: 'Asia/Shanghai' },
          rule: input.timing,
        },
      };
    },
    async update() { calls.push('update'); return { ok: false, code: 'not-implemented', message: 'test' }; },
    async run(id) { calls.push(`run:${id}`); return { ok: true, value: { id: 'r', taskId: id, trigger: 'manual', occurrenceAt: ACTIVE.scheduledAt, startedAt: ACTIVE.updatedAt, finishedAt: ACTIVE.updatedAt, ok: true, durationMs: 1 } }; },
    async pause(id) { calls.push(`pause:${id}`); return { ok: true, value: { ...ACTIVE, id, status: 'paused' } }; },
    async resume(id) { calls.push(`resume:${id}`); return { ok: true, value: { ...ACTIVE, id } }; },
    async remove(id) { calls.push(`remove:${id}`); return { ok: true, value: { deleted: true } }; },
    async status() { return { ok: true, value: { ready: true } }; },
  };
  return { api, calls, created };
}

function setInput(element: Element | null, value: string): void {
  if (!(element instanceof HTMLInputElement)) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

function page(tasks: readonly ScheduleTaskView[], api: ScheduleApi) {
  const store = new ScheduleStore(api);
  const localeSource = createLocaleSource();
  return { store, localeSource, element: createElement(SchedulePage, {
    params: {},
    back: () => undefined,
    t: (key: string) => key,
    store,
    localeSource,
    api,
  }) };
}

describe('自动化任务页', () => {
  it('中英字典键位一致且都非空', () => {
    expect(Object.keys(DICT_EN).sort()).toEqual(Object.keys(DICT_ZH).sort());
    for (const value of Object.values(DICT_EN)) expect(value.trim()).not.toBe('');
  });

  it('页头复用核心 PageHeader:图标返回键 + 标题 + 新建动作', async () => {
    const { api } = fakeApi([]);
    const { store, element } = page([], api);
    await store.refresh();
    const mounted = mount(element);
    const header = mounted.query('.dsh-invest-page-header');
    expect(header).not.toBeNull();
    expect(mounted.query('.dsh-invest-schedule-header')).toBeNull();
    expect(header?.querySelector('.dsh-invest-page-back')?.getAttribute('aria-label')).toBe('pageStack.back');
    expect(header?.querySelector('.dsh-invest-page-title')?.textContent).toBe('Scheduled tasks');
    expect(header?.querySelector('.dsh-invest-page-actions button')?.textContent).toBe('New');
    mounted.unmount();
    store.dispose();
  });

  it('列表显示状态、下次触发与宿主页实验开关', async () => {
    const { api } = fakeApi([ACTIVE, PAUSED]);
    const { store, element } = page([ACTIVE, PAUSED], api);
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
    const { store, element } = page([ACTIVE, PAUSED], api);
    await store.refresh();
    const mounted = mount(element);
    const all = mounted.queryAll('.dsh-invest-schedule-filter').find((one) => one.textContent?.startsWith('All'));
    await flush(() => { all?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.text()).toContain('Close review');
    mounted.unmount();
    store.dispose();
  });

  it('内置任务单独成节，选中后展开子项', async () => {
    const { api, calls } = fakeApi([], [DECLARED]);
    const { store, element } = page([], api);
    await store.refresh();
    const mounted = mount(element);
    expect(mounted.text()).toContain('Built in');
    expect(mounted.text()).toContain('Catalog refresh');
    expect(mounted.text()).toContain('2 items');

    const row = mounted.query('[data-testid="schedule-row-core:catalog:refresh"]') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    expect(calls).toContain('declared:core:catalog:refresh');
    const text = mounted.text();
    expect(text).toContain('Managed by dsh-invest');
    expect(text).toContain('SSE · equity');
    expect(text).toContain('SSE · etf');
    expect(text).toContain('Scheduling is managed by its plugin');
    mounted.unmount();
    store.dispose();
  });

  it('空态给出三个推荐任务', async () => {
    const { api } = fakeApi([]);
    const { store, element } = page([], api);
    await store.refresh();
    const mounted = mount(element);
    const text = mounted.text();
    expect(text).toContain('Pre-open check');
    expect(text).toContain('Close review');
    expect(text).toContain('Watchlist alert');
    mounted.unmount();
    store.dispose();
  });

  it('立即执行调用 api.run 并显示结果', async () => {
    const { api, calls } = fakeApi([ACTIVE]);
    const { store, element } = page([ACTIVE], api);
    await store.refresh();
    const mounted = mount(element);
    const row = mounted.query('.dsh-invest-schedule-row') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    const run = mounted.queryAll('button').find((one) => one.textContent === 'Run now');
    await flush(() => { run?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(calls).toContain('run:task-1');
    expect(mounted.text()).toContain('Run finished');
    mounted.unmount();
    store.dispose();
  });

  it('列表按下次触发排,只有最近的一行用强调色标记', async () => {
    const later: ScheduleTaskView = { ...ACTIVE, id: 'task-3', title: 'Weekly sync', nextAt: '2026-12-05T01:00:00.000Z' };
    const { api } = fakeApi([later, PAUSED, ACTIVE]);
    const { store, element } = page([later, PAUSED, ACTIVE], api);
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

  it('选中任务后检查器给出下次触发的钟点与时间规则', async () => {
    const { api } = fakeApi([ACTIVE]);
    const { store, element } = page([ACTIVE], api);
    await store.refresh();
    const mounted = mount(element);
    const row = mounted.query('[data-testid="schedule-row-task-1"]') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    expect(mounted.query('[data-testid="schedule-inspector"] .dsh-invest-schedule-next-clock')?.textContent).toBe('09:20');
    expect(mounted.query('[data-testid="schedule-inspector"] .dsh-invest-schedule-rule code')?.textContent).toBe('20 9 * * 1-5');
    expect(mounted.text()).toContain('/tmp/ws');
    mounted.unmount();
    store.dispose();
  });

  it('新建表单:daily 收钟点，weekly 收星期', async () => {
    const { api, created } = fakeApi([]);
    const { store, element } = page([], api);
    await store.refresh();
    const mounted = mount(element);
    const create = mounted.query('.dsh-invest-page-actions button') as HTMLElement | null;
    await flush(() => { create?.click(); });
    await settle();

    await flush(() => { setInput(mounted.query('[data-field="title"]'), 'Daily check'); });
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), '/tmp/ws'); });
    const daily = mounted.query('[data-kind="daily"]');
    await flush(() => { daily?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    await flush(() => { setInput(mounted.query('[data-field="time"]'), '09:20'); });
    const save = mounted.queryAll('.dsh-invest-schedule-form button').find((one) => one.textContent === 'Save');
    await flush(() => { save?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(created[0]?.timing).toMatchObject({ kind: 'daily', time: '09:20' });

    const again = mounted.query('.dsh-invest-page-actions button') as HTMLElement | null;
    await flush(() => { again?.click(); });
    await settle();
    const weekly = mounted.query('[data-kind="weekly"]');
    await flush(() => { weekly?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.queryAll('[data-weekday]')).toHaveLength(7);
    await flush(() => { setInput(mounted.query('[data-field="title"]'), 'Weekly check'); });
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), '/tmp/ws'); });
    await flush(() => { setInput(mounted.query('[data-field="time"]'), '10:30'); });
    for (const day of [0, 5]) {
      await flush(() => {
        mounted.query(`[data-weekday="${day}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }
    const saveWeekly = mounted.queryAll('.dsh-invest-schedule-form button').find((one) => one.textContent === 'Save');
    await flush(() => { saveWeekly?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(created[1]?.timing).toMatchObject({ kind: 'weekly', time: '10:30', weekdays: [0, 1, 2, 3, 4] });
    mounted.unmount();
    store.dispose();
  });

  it('详情用原始规则显示可读文案', async () => {
    const daily: ScheduleTaskView = {
      ...ACTIVE,
      id: 'task-daily',
      title: 'Daily check',
      timing: { kind: 'cron', expression: '20 9 * * *', timeZone: 'Asia/Shanghai' },
      rule: { kind: 'daily', time: '09:20', timeZone: 'Asia/Shanghai' },
    };
    const { api } = fakeApi([daily]);
    const { store, element } = page([daily], api);
    await store.refresh();
    const mounted = mount(element);
    const row = mounted.query('[data-testid="schedule-row-task-daily"]') as HTMLElement | null;
    await flush(() => { row?.click(); });
    await settle();
    expect(mounted.query('[data-testid="schedule-rule"]')?.textContent).toBe('Daily 09:20 · Asia/Shanghai');
    mounted.unmount();
    store.dispose();
  });

  it('新建表单:切到 RRULE 换成文本域,校验失败留在表单里', async () => {
    const { api } = fakeApi([]);
    const { store, element } = page([], api);
    await store.refresh();
    const mounted = mount(element);
    const create = mounted.query('.dsh-invest-page-actions button') as HTMLElement | null;
    await flush(() => { create?.click(); });
    await settle();
    const save = mounted.queryAll('.dsh-invest-schedule-form button').find((one) => one.textContent === 'Save');
    await flush(() => { save?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.query('.dsh-invest-schedule-form-error')?.textContent).toBe('Title, handler, workspace and timing are required.');

    const rrule = mounted.queryAll('.dsh-invest-schedule-chip').find((one) => one.textContent === 'RRULE');
    await flush(() => { rrule?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.query('.dsh-invest-schedule-textarea')).not.toBeNull();
    mounted.unmount();
    store.dispose();
  });
});
