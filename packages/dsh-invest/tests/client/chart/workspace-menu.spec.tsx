/**
 * 本地 workspace 菜单。
 * @module tests/client/chart/workspace-menu
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { flush, mount } from '../helpers/kit.ts';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import { WorkspaceMenu } from '../../../src/client/components/workspace-menu.tsx';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

afterEach(() => { document.body.innerHTML = ''; });

describe('WorkspaceMenu', () => {
  it('新建/保存/我的布局/应用/删除/搜索/探索/Esc', async () => {
    const onNew = vi.fn();
    const onSave = vi.fn();
    const onPublish = vi.fn();
    const onApply = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();
    const view = mount(createElement(WorkspaceMenu, {
      t,
      layouts: [
        { id: 'a', name: 'Layout A', updatedAt: 1_700_000_000_000 },
        { id: 'b', name: 'Layout B', updatedAt: 1_700_000_000_000 },
      ],
      onNew, onSave, onPublish, onApply, onDelete, onClose,
    }));
    const items = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item');
    await flush(() => { items[0]!.click(); });
    expect(onNew).toHaveBeenCalled();
    await flush(() => { items[1]!.click(); });
    expect(onSave).toHaveBeenCalled();
    await flush(() => { items[2]!.click(); });
    expect(onPublish).toHaveBeenCalled();
    await flush(() => { items[3]!.click(); });
    const apply = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-apply');
    expect(apply).toHaveLength(2);
    await flush(() => { apply[0]!.click(); });
    expect(onApply).toHaveBeenCalledWith('a');
    const remove = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-delete');
    await flush(() => { remove[0]!.click(); });
    expect(onDelete).toHaveBeenCalledWith('a');
    const search = document.querySelector<HTMLInputElement>('.dsh-invest-workspace-search-input')!;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(search, 'Layout B');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelectorAll('.dsh-invest-workspace-apply')).toHaveLength(1);
    expect(document.querySelector('.dsh-invest-workspace-item:disabled .dsh-invest-workspace-soon')?.textContent).toBe(DICT_ZH['workspace.soon']);
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalled();
    await flush(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();

    const empty = mount(createElement(WorkspaceMenu, {
      t, layouts: [], onNew, onSave, onPublish, onApply, onDelete, onClose,
    }));
    await flush(() => {
      (document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item')[3] as HTMLButtonElement).click();
    });
    expect(document.querySelector('.dsh-invest-workspace-empty')?.textContent).toBe(DICT_ZH['workspace.empty']);
    empty.unmount();
  });
});
