/**
 * 布局/同步 popover。
 * @module tests/client/chart/layout-dialog
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { flush, mount } from '../helpers/kit.ts';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import { LayoutDialog } from '../../../src/client/components/layout-dialog.tsx';
import type { WorkspaceInfo } from '../../../src/client/chart/controller.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

function info(overrides: Partial<WorkspaceInfo> = {}): WorkspaceInfo {
  return { id: '1', label: '1', rows: 1, cols: 1, cells: 1, sync: {}, ...overrides };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('LayoutDialog', () => {
  it('画预设、点布局、切同步、Esc 关闭', async () => {
    const onSelect = vi.fn();
    const onSync = vi.fn();
    const onClose = vi.fn();
    const view = mount(createElement(LayoutDialog, {
      t, layout: info({ id: 'g2x2', sync: { symbol: true } }), onSelect, onSync, onClose,
    }));
    const presets = document.querySelectorAll('.dsh-invest-layout-preset');
    expect(presets).toHaveLength(10);
    expect((presets[4] as HTMLElement).dataset['active']).toBe('true');
    await flush(() => { (presets[1] as HTMLButtonElement).click(); });
    expect(onSelect).toHaveBeenCalledWith('2h');
    const switches = document.querySelectorAll<HTMLInputElement>('.dsh-invest-layout-sync-row input');
    expect(switches).toHaveLength(4);
    expect(switches[0]!.checked).toBe(true);
    await flush(() => { switches[1]!.click(); });
    expect(onSync).toHaveBeenCalledWith('timeframe', true);
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalled();
    view.unmount();
  });
});
