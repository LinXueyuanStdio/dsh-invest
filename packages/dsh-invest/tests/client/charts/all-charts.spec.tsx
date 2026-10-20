/**
 * 「我的全部布局」：列出**全部**图（含没打开的），打开/改名/删除。
 *
 * 删除是两步：第一下变成「确认删除」，第二下才真的删。删除在后端是**搬进回收站**，
 * 界面上必须说清这件事，否则用户会以为文件没了。
 * @module tests/client/charts/all-charts
 */

import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { AllChartsDialog } from '../../../src/client/components/all-charts-dialog.tsx';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import type { ChartSummary } from '../../../src/shared/charts.ts';
import { flush, mount } from '../helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 一条摘要。 */
function chart(slug: string, name: string, extra: Partial<ChartSummary> = {}): ChartSummary {
  return { slug, name, symbol: 'BINANCE:BTCUSDT', timeframe: '60', revision: 1, updatedAt: 1, source: 'file', ...extra };
}

/** 默认 props。 */
function props(overrides: Partial<Parameters<typeof AllChartsDialog>[0]> = {}) {
  return {
    t,
    charts: [chart('btc', 'BTC Spot'), chart('old', 'Old Chart')],
    open: ['btc'],
    active: 'btc',
    onOpen: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
}

describe('AllChartsDialog', () => {
  it('列出全部图（含未打开的），broken 的带说明', () => {
    const view = mount(<AllChartsDialog {...props({
      charts: [chart('btc', 'BTC Spot'), chart('bad', 'Broken', { broken: 'not-implemented' })],
    })} />);
    const rows = view.queryAll('.dsh-invest-all-charts-row');
    expect(rows.map((row) => row.getAttribute('data-slug'))).toEqual(['btc', 'bad']);
    expect(rows[1]?.textContent).toContain(t('chartTabs.broken'));
    view.unmount();
  });

  it('打开未打开的图：回调 onOpen', () => {
    const given = props();
    const view = mount(<AllChartsDialog {...given} />);
    view.queryAll('.dsh-invest-all-charts-open')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(given.onOpen).toHaveBeenCalledWith('old');
    view.unmount();
  });

  it('删除要二次确认；确认后回调 onDelete', async () => {
    const given = props();
    const view = mount(<AllChartsDialog {...given} />);
    const first = view.queryAll('.dsh-invest-all-charts-delete')[1]!;
    await flush(() => { first.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(given.onDelete).not.toHaveBeenCalled();
    expect(view.query('.dsh-invest-all-charts-confirm')?.textContent).toContain(t('chartTabs.deleteConfirm'));
    await flush(() => {
      view.query('.dsh-invest-all-charts-confirmed')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(given.onDelete).toHaveBeenCalledWith('old');
    view.unmount();
  });

  it('取消二次确认不删', () => {
    const given = props();
    const view = mount(<AllChartsDialog {...given} />);
    view.queryAll('.dsh-invest-all-charts-delete')[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    view.query('.dsh-invest-all-charts-cancel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(given.onDelete).not.toHaveBeenCalled();
    view.unmount();
  });

  it('改名：输入框回车回调 onRename', async () => {
    const given = props();
    const view = mount(<AllChartsDialog {...given} />);
    await flush(() => { view.queryAll('.dsh-invest-all-charts-rename')[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const input = view.query('.dsh-invest-all-charts-rename-input') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '新名字');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(given.onRename).toHaveBeenCalledWith('btc', '新名字');
    view.unmount();
  });
});
