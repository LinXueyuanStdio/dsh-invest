/**
 * dock 布局：Vela 侧栏里的详情面板。
 *
 * 主图已经是 Vela 的 K 线，这里不再画第二张图；只把 tab 条 portal 到 Vela
 * panel 的 header，body 里放当前 tab。没有 headerSlot 时 tab 条留在 body 顶部，
 * 方便测试/旧宿主。
 *
 * @module dsh-invest/client/instrument/builtin/dock
 */

import { createElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { parseDetailSymbol } from '../../detail-model.ts';
import type { DetailSection } from '../../../shared/detail.ts';
import type { InstrumentDetailTemplateProps } from '../types.ts';
import { reportDetailTab } from '../telemetry.ts';

/**
 * dock 模板。
 * @param props - 模板入参。
 * @returns dock 面板。
 */
export function DockLayout(props: InstrumentDetailTemplateProps): ReactNode {
  const { ctx, state, slots } = props;
  const parsed = parseDetailSymbol(ctx.target.instrumentId);
  const section = (state.tab.startsWith('core:') ? state.tab.slice('core:'.length) : state.tab) as DetailSection;
  const active = state.sections[section];
  const tabs = createElement('div', {
    className: 'dsh-invest-instrument-tabs',
    role: 'tablist',
    'data-testid': 'instrument-detail-tabs',
    onKeyDown: (event: { key: string; preventDefault(): void }) => {
      const at = state.tabs.findIndex((tab) => tab.id === state.tab);
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const next = event.key === 'Home' ? state.tabs[0] : state.tabs.at(-1);
        if (next !== undefined) {
          reportDetailTab(state.target.instrumentId, state.tab, next.id);
          ctx.setTab(next.id);
        }
        return;
      }
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const next = state.tabs[(at + delta + state.tabs.length) % state.tabs.length];
      if (next !== undefined) {
        reportDetailTab(state.target.instrumentId, state.tab, next.id);
        ctx.setTab(next.id);
      }
    },
  }, state.tabs.map((tab) => {
    const compat = tab.id.startsWith('core:') ? tab.id.slice('core:'.length) : tab.id;
    return createElement('button', {
      key: tab.id,
      type: 'button',
      role: 'tab',
      id: `dsh-invest-instrument-tab-${tab.id}`,
      className: 'dsh-invest-instrument-tab',
      'data-testid': `stock-detail-tab-${compat}`,
      'aria-selected': tab.id === state.tab ? 'true' : 'false',
      'aria-controls': `dsh-invest-instrument-panel-${tab.id}`,
      tabIndex: tab.id === state.tab ? 0 : -1,
      onClick: () => {
        reportDetailTab(state.target.instrumentId, state.tab, tab.id);
        ctx.setTab(tab.id);
      },
    }, ctx.tabTitle?.(tab.id) ?? tab.title);
  }));
  return createElement('section', {
    className: 'dsh-invest-instrument-detail is-dock',
    'data-testid': 'stock-detail-panel',
    'data-symbol': ctx.target.instrumentId,
    'data-variant': 'dock',
    'data-venue': parsed.venue,
    'data-ticker': parsed.ticker,
    'data-tab': section,
  },
  ctx.headerSlot === undefined ? tabs : createPortal(tabs, ctx.headerSlot),
  createElement('div', {
    className: 'dsh-invest-instrument-dock-head',
  }, createElement('button', {
    type: 'button',
    className: 'dsh-invest-instrument-icon-button',
    'data-testid': 'stock-detail-info',
    'aria-label': ctx.locale === 'en' ? 'Source and update time' : '数据来源与更新时间',
    title: `${ctx.locale === 'en' ? 'Source' : '来源'}: ${active?.source?.label[ctx.locale] ?? '—'}`,
  }, '?')),
  createElement('div', {
    className: 'dsh-invest-instrument-body dsh-invest-instrument-dock-body',
    'data-testid': 'instrument-detail-body',
    role: 'tabpanel',
    id: `dsh-invest-instrument-panel-${state.tab}`,
    'aria-labelledby': `dsh-invest-instrument-tab-${state.tab}`,
  }, slots.tabBody()));
}
