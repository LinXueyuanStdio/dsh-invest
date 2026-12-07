/**
 * 标准布局：header 固定、滚动区里依次是报价 / 图表 / 图表工具条 / tab 条 / body。
 *
 * 与旧 `instrument-detail-page` 的区域顺序一致；所有可注入的位置都走
 * `props.slots.*()`，模板不再自己画插件内容。
 *
 * @module dsh-invest/client/instrument/builtin/layout
 */

import { createElement, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { copy } from '../../detail-model.ts';
import { formatAmount, formatPercent, formatPrice, formatVolume } from '../../detail-format.ts';
import { useDetailQuote } from '../quote-source.tsx';
import type { DetailContext, InstrumentDetailTemplateProps } from '../types.ts';

/** 报价块：大价格 + 六项 facts；ticker 帧只重渲染它自己。 */
function QuoteBlock(props: { readonly ctx: DetailContext; readonly facts: ReactNode }): ReactNode {
  const { ctx, facts } = props;
  const quote = useDetailQuote(ctx);
  const price = quote?.price;
  const changePct = quote?.changePct;
  const tone = changePct === undefined ? '' : changePct >= 0 ? 'is-up' : 'is-down';
  const items = quote === undefined
    ? []
    : [
      { key: 'open', label: copy(ctx.locale, '今开', 'Open'), value: formatPrice(quote.open) },
      { key: 'high', label: copy(ctx.locale, '最高', 'High'), value: formatPrice(quote.high) },
      { key: 'low', label: copy(ctx.locale, '最低', 'Low'), value: formatPrice(quote.low) },
      { key: 'prevClose', label: copy(ctx.locale, '昨收', 'Prev close'), value: formatPrice(quote.prevClose) },
      { key: 'volume', label: copy(ctx.locale, '成交量', 'Volume'), value: formatVolume(quote.volume) },
      { key: 'turnover', label: copy(ctx.locale, '成交额', 'Turnover'), value: formatAmount(quote.amount) },
    ];
  return createElement('div', { className: 'dsh-invest-instrument-quote' },
    createElement('div', {
      className: `dsh-invest-instrument-price ${tone}`,
      'data-testid': 'instrument-detail-price',
    },
    createElement('strong', null, price === undefined ? '—' : formatPrice(price)),
    createElement('span', null, formatPercent(changePct))),
    createElement('dl', { className: 'dsh-invest-instrument-facts', 'data-testid': 'instrument-detail-facts' },
      items.map((fact) => createElement('div', { className: 'dsh-invest-instrument-fact', key: fact.key },
        createElement('dt', null, fact.label),
        createElement('dd', null, fact.value))),
      facts));
}

/** 触屏/手写笔的滑动才算手势；鼠标拖动留给文本选择。 */
function isSwipePointer(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

/** 当前有没有非空选区；有就不把这次拖动当手势。 */
function hasTextSelection(): boolean {
  if (typeof globalThis.getSelection !== 'function') return false;
  return globalThis.getSelection()?.isCollapsed === false;
}

/**
 * 标准布局。
 * @param props - 模板入参（ctx / state / slots）。
 * @returns 页面节点。
 */
export function StandardLayout(props: InstrumentDetailTemplateProps): ReactNode {
  const { ctx, state, slots } = props;
  const swipe = useRef<{ x: number; y: number; selected: boolean } | undefined>(undefined);
  const [slide, setSlide] = useState<'left' | 'right' | undefined>(undefined);
  useEffect(() => {
    if (slide === undefined) return undefined;
    const timer = setTimeout(() => { setSlide(undefined); }, 220);
    return () => { clearTimeout(timer); };
  }, [slide]);
  const style = {
    ...(ctx.colors.up === undefined ? {} : { '--dsh-detail-up': ctx.colors.up }),
    ...(ctx.colors.down === undefined ? {} : { '--dsh-detail-down': ctx.colors.down }),
  } as CSSProperties;
  return createElement('section', {
    className: `dsh-invest-instrument-detail is-${ctx.variant}`,
    'data-testid': 'instrument-detail-page',
    'data-variant': ctx.variant,
    'data-tab': state.tab,
    style,
  },
  slots.header(),
  createElement('div', {
    className: 'dsh-invest-instrument-scroll',
    'data-testid': 'instrument-detail-scroll',
  },
  createElement(QuoteBlock, { ctx, facts: slots.facts() }),
  ctx.chrome.chart !== false
    ? createElement('div', { className: 'dsh-invest-instrument-chart-block' },
      createElement('div', { className: 'dsh-invest-instrument-chart-stage-wrap' },
        slots.chart(),
        createElement('div', { className: 'dsh-invest-instrument-chart-overlay' }, slots.chartOverlay())),
      slots.chartToolbar())
    : null,
  slots.tabs(),
  createElement('div', {
    className: 'dsh-invest-instrument-body',
    'data-testid': 'instrument-detail-body',
    ...(slide === undefined ? {} : { 'data-slide': slide }),
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      /*
       * 只有触屏/手写笔的横向滑动才切 tab。鼠标按住拖动是**选文字**：
       * 在 tab 正文里划词会先经过这里，之前会把一次选区变成一次切页。
       */
      swipe.current = isSwipePointer(event.pointerType)
        ? { x: event.clientX, y: event.clientY, selected: hasTextSelection() }
        : undefined;
    },
    onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => {
      const origin = swipe.current;
      swipe.current = undefined;
      if (origin === undefined || state.tabs.length === 0) return;
      if (!origin.selected && hasTextSelection()) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy)) return;
      const index = state.tabs.findIndex((tab) => tab.id === state.tab);
      if (index < 0) return;
      const delta = dx < 0 ? 1 : -1;
      const next = state.tabs[(index + delta + state.tabs.length) % state.tabs.length];
      if (next === undefined) return;
      setSlide(dx < 0 ? 'left' : 'right');
      ctx.setTab(next.id);
    },
    onPointerCancel: () => { swipe.current = undefined; },
  }, slots.tabBody())));
}
