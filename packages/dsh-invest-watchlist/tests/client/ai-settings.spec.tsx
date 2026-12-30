/**
 * 表格设置里的 AI 列:新建、两指标、脏表单确认、删除与上限。
 */

import { describe, expect, it, vi } from 'vitest';
import type { WatchlistAiColumn } from 'dsh-invest/client/service';
import { TableSettings } from '../../src/client/components/table-settings.tsx';
import { aiContributions, aiColumnStates, type AiColumnState } from '../../src/client/ai-columns.ts';
import { resolveColumns } from '../../src/client/columns.ts';
import { DEFAULT_TABLE_PREFS } from '../../src/client/table-prefs.ts';
import { DICT_EN, interpolate, type Translate } from '../../src/client/i18n.ts';
import { DEFAULT_PREFS } from '../../src/client/settings.ts';
import { flush, mount } from './helpers/kit.ts';

const t: Translate = (key, vars) => interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? String(key), vars);

const COLUMN: WatchlistAiColumn = {
  id: 'col-1',
  name: '多空判断',
  metrics: [
    {
      id: 'met-1',
      label: '评分',
      prompt: '打分',
      mode: 'each',
      kind: 'number',
      decimals: 0,
      suffix: '分',
      direction: 'higher-is-up',
      provider: 'p',
      model: 'm',
    },
  ],
};

const DOCUMENT = {
  schemaVersion: 3 as const,
  revision: 4,
  createdAt: 1,
  updatedAt: 1,
  groups: [{ id: 'g', name: '自选', parentId: null, order: 0, aiColumns: [COLUMN] }],
  items: [
    { id: 'i-1', venue: 'binance', ticker: 'BTCUSDT', groupId: 'g', order: 0, addedAt: 1 },
  ],
};

function render(overrides: {
  columns?: readonly WatchlistAiColumn[];
  noGroup?: boolean;
  states?: ReadonlyMap<string, AiColumnState>;
  snapshot?: unknown;
  api?: unknown;
  onSave?: (column: WatchlistAiColumn, refresh: boolean) => Promise<{ ok: boolean; message?: string }>;
  onDelete?: (columnId: string) => Promise<{ ok: boolean; message?: string }>;
} = {}) {
  const columns = resolveColumns(aiContributions(overrides.columns ?? [COLUMN]), undefined);
  const onSave = overrides.onSave ?? vi.fn(async () => ({ ok: true }));
  const onDelete = overrides.onDelete ?? vi.fn(async () => ({ ok: true }));
  const onClose = vi.fn();
  const view = mount(
    <TableSettings
      renderCardPicker={() => <div />}
      t={t}
      columns={columns}
      view={undefined}
      groupManager={{
        groups: DOCUMENT.groups, items: DOCUMENT.items, t, locale: 'en', quotes: new Map(),
        onPatch: vi.fn(), onNotify: vi.fn(), onReorderGroups: vi.fn(),
      }}
      prefs={{ ...DEFAULT_PREFS, status: 'ready', writable: true }}
      settings={{ subscribe: () => () => {}, getSnapshot: () => ({ ...DEFAULT_PREFS, status: 'ready', writable: true }), attach: () => () => {}, set: vi.fn() }}
      tablePrefs={DEFAULT_TABLE_PREFS}
      onTablePrefs={vi.fn()}
      hasFunding={false}
      onImport={vi.fn()}
      onImportTradingView={vi.fn()}
      onSetView={vi.fn()}
      onResetColumns={vi.fn()}
      onCreateGroup={vi.fn()}
      ai={{
        groupId: overrides.noGroup ? undefined : 'g',
        rowCount: 5,
        columns: overrides.columns ?? [COLUMN],
        states: overrides.states ?? new Map(),
        snapshot: overrides.snapshot as never,
        errors: new Map(),
        api: overrides.api as never,
        models: async () => ({
          ok: true,
          models: [{ provider: 'p', id: 'm', name: 'Model' }],
          default: { provider: 'p', id: 'm' },
        }),
        onSave,
        onDelete,
        onRefresh: async () => ({ ok: true }),
        onRefreshCell: async () => ({ ok: true }),
        lookup: () => undefined,
      }}
      onClose={onClose}
    />,
  );
  return { ...view, onSave, onDelete, onClose };
}

function setValue(element: Element, value: string): void {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('AI 列设置', () => {
  it('行内有 AI 标签、第二行状态与编辑齿轮', () => {
    const states = aiColumnStates([COLUMN], undefined, new Set(['col-1']));
    const view = render({ states });
    expect(document.querySelector('[data-testid="settings-ai-sub-col-1"]')?.textContent).toContain('评分');
    expect(document.querySelector('[data-testid="settings-ai-edit-col-1"]')).not.toBeNull();
    view.unmount();
  });

  it('搜索有匹配时也能带入提示词，返回保留搜索，普通新建不沿用提示词', async () => {
    const view = render();
    const search = () => document.querySelector<HTMLInputElement>('[data-testid="settings-column-search"]')!;
    const suggestion = () => document.querySelector<HTMLButtonElement>('[data-testid="settings-ai-from-search"]');
    const prompt = () => document.querySelector<HTMLTextAreaElement>('[data-testid="ai-metric-prompt-0"]')!;
    await flush(() => setValue(search(), '   '));
    expect(suggestion()).toBeNull();
    await flush(() => setValue(search(), ' 多空 '));
    expect(document.querySelector('.is-add')?.textContent).toContain('多空判断');
    await flush(() => suggestion()!.click());
    expect(prompt().value).toBe('多空');
    expect(view.onSave).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="ai-column-editor"]')?.textContent)
      .toContain(t('aiColumn.estimate', { n: 5 }));
    await flush(() => document.querySelector<HTMLButtonElement>('[data-testid="ai-editor-back"]')!.click());
    expect(search().value).toBe(' 多空 ');
    await flush(() => document.querySelector<HTMLButtonElement>('[data-testid="settings-new-ai"]')!.click());
    expect(prompt().value).toBe('');
    view.unmount();
  });

  it('搜索入口遵守分组与列数限制', async () => {
    for (const options of [
      { noGroup: true, columns: [] },
      { columns: Array.from({ length: 20 }, (_, i) => ({ ...COLUMN, id: `col-${i}` })) },
    ]) {
      const view = render(options);
      await flush(() => setValue(document.querySelector('[data-testid="settings-column-search"]')!, '自定义提示词'));
      const suggestion = document.querySelector<HTMLButtonElement>('[data-testid="settings-ai-from-search"]')!;
      expect(suggestion.disabled).toBe(true);
      await flush(() => suggestion.click());
      expect(document.querySelector('[data-testid="ai-column-editor"]')).toBeNull();
      view.unmount();
    }
  });

  it('长搜索词保留在草稿里，超限时阻止静默截断，修正后按整组保存', async () => {
    const view = render({ columns: [] });
    const query = '分'.repeat(2001);
    await flush(() => setValue(document.querySelector('[data-testid="settings-column-search"]')!, query));
    const button = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
    await flush(() => button('settings-ai-from-search').click());
    const prompt = document.querySelector<HTMLTextAreaElement>('[data-testid="ai-metric-prompt-0"]')!;
    expect(prompt.value).toBe(query);
    await flush(() => setValue(document.querySelector('[data-testid="ai-column-name"]')!, '评分'));
    await flush(() => button('ai-save').click());
    expect(view.onSave).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="ai-editor-error"]')?.textContent).toContain('2000');
    await flush(() => setValue(prompt, '组内按表现打分'));
    await flush(() => button('ai-metric-mode-group-0').click());
    expect(document.querySelector('[data-testid="ai-column-editor"]')?.textContent)
      .toContain(t('aiColumn.estimate', { n: 1 }));
    await flush(() => button('ai-save').click());
    expect(document.querySelector<HTMLInputElement>('[data-testid="settings-column-search"]')?.value).toBe('');
    expect(view.onSave).toHaveBeenCalledWith(expect.objectContaining({
      metrics: [expect.objectContaining({ mode: 'group', prompt: '组内按表现打分' })],
    }), true);
    view.unmount();
  });

  it('新建两个指标:填完保存,onSave 收到两指标', async () => {
    const view = render({ columns: [] });
    await flush(() => { (document.querySelector('[data-testid="settings-new-ai"]') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="settings-pane-ai-editor"]')).not.toBeNull();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-column-name"]')!, '多空判断'); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-label-0"]')!, '评分'); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-prompt-0"]')!, '打分'); });
    await flush(() => { (document.querySelector('[data-testid="ai-add-metric"]') as HTMLButtonElement).click(); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-label-1"]')!, '风险'); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-prompt-1"]')!, '给风险'); });
    await flush(() => { (document.querySelector('[data-testid="ai-save"]') as HTMLButtonElement).click(); });
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(view.onSave).toHaveBeenCalledTimes(1);
    const [column, refresh] = (view.onSave as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [WatchlistAiColumn, boolean];
    expect(refresh).toBe(true);
    expect(column.name).toBe('多空判断');
    expect(column.metrics).toHaveLength(2);
    expect(column.metrics.map((metric) => metric.label)).toEqual(['评分', '风险']);
    view.unmount();
  });

  it('两个指标缺标签时报错,不保存', async () => {
    const view = render({ columns: [] });
    await flush(() => { (document.querySelector('[data-testid="settings-new-ai"]') as HTMLButtonElement).click(); });
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-column-name"]')!, '多空判断'); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-prompt-0"]')!, '打分'); });
    await flush(() => { (document.querySelector('[data-testid="ai-add-metric"]') as HTMLButtonElement).click(); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-metric-prompt-1"]')!, '给风险'); });
    await flush(() => { (document.querySelector('[data-testid="ai-save"]') as HTMLButtonElement).click(); });
    expect(view.onSave).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="ai-editor-error"]')?.textContent).toBeTruthy();
    view.unmount();
  });

  it('有改动时返回要二次确认', async () => {
    const view = render();
    await flush(() => { (document.querySelector('[data-testid="settings-ai-edit-col-1"]') as HTMLButtonElement).click(); });
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { setValue(document.querySelector('[data-testid="ai-column-name"]')!, '换个名字'); });
    await flush(() => { (document.querySelector('[data-testid="ai-editor-back"]') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="ai-editor-discard"]')).not.toBeNull();
    await flush(() => { (document.querySelector('[data-testid="ai-editor-discard"] button') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="ai-column-editor"]')).not.toBeNull();
    await flush(() => { (document.querySelector('[data-testid="ai-editor-back"]') as HTMLButtonElement).click(); });
    await flush(() => { (document.querySelector('[data-testid="ai-discard-confirm"]') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="ai-column-editor"]')).toBeNull();
    view.unmount();
  });

  it('删除要确认;满 20 列时新建禁用', async () => {
    const view = render();
    await flush(() => { (document.querySelector('[data-testid="settings-ai-edit-col-1"]') as HTMLButtonElement).click(); });
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { (document.querySelector('[data-testid="ai-delete"]') as HTMLButtonElement).click(); });
    await flush(() => { (document.querySelector('[data-testid="ai-delete-confirm"]') as HTMLButtonElement).click(); });
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(view.onDelete).toHaveBeenCalledWith('col-1');
    view.unmount();

    const twenty = Array.from({ length: 20 }, (_, index) => ({ ...COLUMN, id: `col-${String(index)}` }));
    const full = render({ columns: twenty });
    const button = document.querySelector('[data-testid="settings-new-ai"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    full.unmount();
  });

  it('AI 行的运行状态按钮打开详情页,读到历史后能返回列', async () => {
    const api = {
      runs: vi.fn(async () => ({
        ok: true,
        runs: [{
          id: 1,
          columnId: 'col-1',
          metricIndex: 0,
          startedAt: 1,
          finishedAt: 2,
          calls: 1,
          rows: 1,
          failed: 0,
          status: 'ok',
        }],
      })),
    };
    const view = render({ api });
    await flush(() => { (document.querySelector('[data-testid="settings-ai-run-col-1"]') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="settings-pane-ai-run"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="ai-run-panel"]')).not.toBeNull();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(document.querySelectorAll('[data-testid="airun-history-row"]')).toHaveLength(1);
    await flush(() => { (document.querySelector('[aria-label="Back to columns"]') as HTMLButtonElement).click(); });
    expect(document.querySelector('[data-testid="settings-pane-columns"]')).not.toBeNull();
    view.unmount();
  });
});
