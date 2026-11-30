import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { ScheduleApi } from '../../src/client/api.ts';
import { ScheduleEditorPage, type ScheduleEditorPageParams } from '../../src/client/components/editor-page.tsx';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { ScheduleStore } from '../../src/client/store.ts';
import { ACTIVE, fakeApi, setInput } from './fixtures.ts';
import { flush, mount, settle } from './kit.ts';

function editorPage(api: ScheduleApi, params: ScheduleEditorPageParams = {}) {
  const store = new ScheduleStore(api);
  const localeSource = createLocaleSource();
  const backs: string[] = [];
  return {
    store,
    backs,
    element: createElement(ScheduleEditorPage, {
      params,
      workspace: '/tmp/ws',
      back: () => { backs.push('back'); },
      t: (key: string) => key,
      store,
      api,
      localeSource,
    }),
  };
}

function saveButton(mounted: ReturnType<typeof mount>): HTMLElement | undefined {
  return mounted.queryAll('.dsh-invest-schedule-form button')
    .find((one) => one.textContent === 'Save' || one.textContent === 'Saving…') as HTMLElement | undefined;
}

describe('任务编辑器', () => {
  it('空表单保存给出表单内错误', async () => {
    const { api } = fakeApi([]);
    const { store, element } = editorPage(api);
    await store.refresh();
    const mounted = mount(element);
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.query('.dsh-invest-schedule-form-error')?.textContent)
      .toBe('Title, handler and timing are required.');
    mounted.unmount();
    store.dispose();
  });

  it('新建:留空工作区提交全局，可用当前工作区回填', async () => {
    const { api, created } = fakeApi([]);
    const { store, element } = editorPage(api);
    await store.refresh();
    const mounted = mount(element);
    await flush(() => { setInput(mounted.query('[data-field="title"]'), 'Global check'); });
    const useCurrent = mounted.queryAll('button').find((one) => one.textContent === 'Use current workspace');
    await flush(() => { useCurrent?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect((mounted.query('[data-field="workspace"]') as HTMLInputElement | null)?.value).toBe('/tmp/ws');
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), ''); });
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(created[0]?.workspace).toBeUndefined();
    mounted.unmount();
    store.dispose();
  });

  it('编辑:可以清空工作区改回全局', async () => {
    const { api, updated } = fakeApi([ACTIVE]);
    const { store, element } = editorPage(api, { taskId: ACTIVE.id });
    await store.refresh();
    const mounted = mount(element);
    await settle();
    expect((mounted.query('[data-field="workspace"]') as HTMLInputElement | null)?.disabled).toBe(false);
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), ''); });
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(updated[0]?.workspace).toBeNull();
    mounted.unmount();
    store.dispose();
  });

  it('切到 RRULE 换成文本域;每周收星期', async () => {
    const { api } = fakeApi([]);
    const { store, element } = editorPage(api);
    await store.refresh();
    const mounted = mount(element);
    const rrule = mounted.queryAll('.dsh-invest-schedule-chip').find((one) => one.textContent === 'RRULE');
    await flush(() => { rrule?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.query('[data-field="rrule"]')).not.toBeNull();
    expect(mounted.query('[data-field="expression"]')).toBeNull();

    const weekly = mounted.query('[data-kind="weekly"]');
    await flush(() => { weekly?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(mounted.queryAll('[data-weekday]')).toHaveLength(7);
    mounted.unmount();
    store.dispose();
  });

  it('新建:每天收钟点,保存后提交 daily 规则并回栈', async () => {
    const { api, created } = fakeApi([]);
    const { store, element, backs } = editorPage(api);
    await store.refresh();
    const mounted = mount(element);
    await flush(() => { setInput(mounted.query('[data-field="title"]'), 'Daily check'); });
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), '/tmp/ws'); });
    const daily = mounted.query('[data-kind="daily"]');
    await flush(() => { daily?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    await flush(() => { setInput(mounted.query('[data-field="time"]'), '09:20'); });
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(created[0]?.timing).toMatchObject({ kind: 'daily', time: '09:20' });
    expect(created[0]?.title).toBe('Daily check');
    expect(backs).toContain('back');
    mounted.unmount();
    store.dispose();
  });

  it('新建:每周默认周一至周五,点掉周五后提交四天', async () => {
    const { api, created } = fakeApi([]);
    const { store, element } = editorPage(api);
    await store.refresh();
    const mounted = mount(element);
    await flush(() => { setInput(mounted.query('[data-field="title"]'), 'Weekly check'); });
    await flush(() => { setInput(mounted.query('[data-field="workspace"]'), '/tmp/ws'); });
    const weekly = mounted.query('[data-kind="weekly"]');
    await flush(() => { weekly?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    await flush(() => { setInput(mounted.query('[data-field="time"]'), '10:30'); });
    await flush(() => {
      mounted.query('[data-weekday="5"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(created[0]?.timing).toMatchObject({ kind: 'weekly', time: '10:30', weekdays: [1, 2, 3, 4] });
    mounted.unmount();
    store.dispose();
  });

  it('编辑:用任务现值填表,保存走 update 并回栈', async () => {
    const { api, updated } = fakeApi([ACTIVE]);
    const { store, element, backs } = editorPage(api, { taskId: ACTIVE.id });
    await store.refresh();
    const mounted = mount(element);
    await settle();
    const title = mounted.query('[data-field="title"]') as HTMLInputElement | null;
    expect(title?.value).toBe('Open check');
    await flush(() => { setInput(title, 'Open check v2'); });
    await flush(() => { saveButton(mounted)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(updated[0]?.title).toBe('Open check v2');
    expect(backs).toContain('back');
    mounted.unmount();
    store.dispose();
  });

  it('推荐项带来标题、处理器与表达式', async () => {
    const { api } = fakeApi([]);
    const { store, element } = editorPage(api, {
      seed: { title: 'Pre-open check', handler: 'market.alert', expression: '*/15 * * * 1-5' },
    });
    await store.refresh();
    const mounted = mount(element);
    await settle();
    expect((mounted.query('[data-field="title"]') as HTMLInputElement | null)?.value).toBe('Pre-open check');
    expect((mounted.query('[data-field="expression"]') as HTMLInputElement | null)?.value).toBe('*/15 * * * 1-5');
    expect(mounted.query('[data-handler="market.alert"]')?.getAttribute('aria-pressed')).toBe('true');
    mounted.unmount();
    store.dispose();
  });
});
