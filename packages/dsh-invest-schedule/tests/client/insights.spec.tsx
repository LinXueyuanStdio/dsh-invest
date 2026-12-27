import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { InsightPage } from '../../src/client/components/insight-page.tsx';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { DEFAULT_INSIGHTS, type InsightKind } from '../../src/shared/insights.ts';
import { mount, flush, settle } from './kit.ts';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Switch: ({ label, checked, onChange, disabled }: {
    label: string; checked: boolean; onChange(value: boolean): void; disabled: boolean;
  }) => createElement('button', {
    type: 'button', role: 'switch', 'aria-label': label, 'aria-checked': checked, disabled,
    onClick: () => onChange(!checked),
  }),
}));

afterEach(() => vi.unstubAllGlobals());

async function page(kind: InsightKind, sessionId?: string) {
  const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, init, body });
    const last = body.action === 'run' ? { at: 1000, title: 'Report', delivered: true, body: 'AAA +6.00%' } : undefined;
    return new Response(JSON.stringify({ ok: true, value: {
      settings: body.settings ?? DEFAULT_INSIGHTS, scheduler: true, groups: [{ id: 'g', name: 'Main' }], last, history: [],
    } }));
  });
  const ui = mount(createElement(InsightPage, {
    params: {}, back: () => undefined, t: (key: string) => key, localeSource: createLocaleSource(), kind, sessionId,
  }));
  await settle();
  const press = async (button: Element | undefined | null) => {
    expect(button).toBeTruthy();
    await flush(() => (button as HTMLButtonElement).click());
    await settle();
  };
  return { ui, calls, press, pick: (label: string) => press(ui.queryAll('button').find((one) => one.textContent === label || one.getAttribute('aria-label') === label)) };
}

it('简报按会话读取工作区，支持切换全局并生成', async () => {
  const { ui, calls, press, pick } = await page('brief', 'session');
  try {
    expect(calls[0]?.body.scope).toBe('workspace');
    expect(calls[0]?.init.headers).toMatchObject({ 'x-dsh-invest-session': 'session' });
    await pick('Global watchlist');
    await press(ui.query('[data-testid="insight-run"]'));
    expect(calls.at(-1)?.body).toMatchObject({ scope: 'global', action: 'run' });
    expect(calls.at(-1)?.init.headers).not.toHaveProperty('x-dsh-invest-session');
    expect(ui.text()).toContain('AAA +6.00%');
  } finally { ui.unmount(); }
});

it('异动规则保存前禁止执行，保存后的请求包含组合条件和启用状态', async () => {
  const { ui, calls, pick, press } = await page('moves');
  try {
    await pick('Main');
    await pick('Loss (%)');
    await pick('Day range (%)');
    await pick('All conditions');
    await pick('Background monitoring');
    const execute = ui.query('[data-testid="insight-run"]') as HTMLButtonElement;
    expect(execute.disabled).toBe(true);
    await press(ui.query('[data-testid="insight-save"]'));
    expect(calls.at(-1)?.url).toBe('/dsh-invest-schedule/insights/moves');
    expect(calls.at(-1)?.body).toMatchObject({
      action: 'save', settings: { groupId: 'g', enabled: true, combine: 'all', limits: { gain: 5, range: 5 } },
    });
    expect(execute.disabled).toBe(false);
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    await press(execute);
    expect(ui.query('[role="alert"]')).toBeTruthy();
    expect(execute.disabled).toBe(false);
  } finally { ui.unmount(); }
});
