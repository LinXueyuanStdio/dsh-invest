/**
 * 核心 header：返回 / 左右切标的 / 身份 / 搜索 / 插件动作。
 *
 * 它是 chain 里的默认贡献（priority 负值），所以插件可以整块替换；替换者仍可
 * 通过 `DetailHeaderParts` 复用这里的部件。
 *
 * @module dsh-invest/client/instrument/builtin/header
 */

import { Children, createElement, Fragment, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { instrumentRefKey } from '../../../shared/invest/identity.ts';
import { copy, detailIdentityOf } from '../../detail-model.ts';
import { marketIdentityIn } from '../../chart/venue-market.ts';
import { hostVenueInfo } from '../../chart/host-provider.ts';
import type { DetailContext, DetailHeaderParts } from '../types.ts';
import { reportToHost } from '../../diagnostics.ts';
import { detailSymbolOf, sameDetailTarget } from '../target.ts';
import { MarketMenu } from './market-menu.tsx';

/** 是否是合约类市场（永续/期货/期权）。 */
function isContract(ctx: DetailContext): boolean {
  if (ctx.target.market === undefined) return false;
  const family = marketIdentityIn(hostVenueInfo(ctx.target.venue ?? ''), ctx.target.market)?.family;
  return family === 'perp' || family === 'future' || family === 'option';
}

/**
 * 默认 header。
 * @param props - 运行时上下文与可复用部件。
 * @returns header 节点。
 */
export function CoreHeader(props: {
  readonly ctx: DetailContext;
  readonly parts: DetailHeaderParts;
  readonly translate: (key: string) => string;
}): ReactNode {
  const { ctx, parts } = props;
  const swipe = useRef<{ x: number; y: number } | undefined>(undefined);
  const swiped = useRef(false);
  const identity = useRef<HTMLDivElement>(null);
  const parsed = detailIdentityOf(ctx.target);
  const code = ctx.target.code ?? parsed.ticker;
  const name = ctx.target.name ?? code;
  const index = ctx.symbols.findIndex((one) => sameDetailTarget(one, ctx.target));
  const actions = parts.actions();
  const meta = createElement('span', { className: 'dsh-invest-instrument-meta' },
    createElement('span', { className: 'dsh-invest-instrument-code' }, code),
    parsed.venue === '' ? null : createElement('span', { className: 'dsh-invest-instrument-venue' }, parsed.venue.toUpperCase()),
    isContract(ctx) ? createElement('span', { className: 'dsh-invest-instrument-contract' }, copy(ctx.locale, '永续', 'Perp')) : null,
    ctx.symbols.length > 1 && index >= 0
      ? createElement('span', { className: 'dsh-invest-instrument-position', 'data-testid': 'instrument-detail-position' }, `${index + 1} / ${ctx.symbols.length}`)
      : null);
  return createElement('header', {
    className: 'dsh-invest-instrument-header',
    'data-testid': 'instrument-detail-header',
  },
  ctx.chrome.back ? parts.back() : null,
  createElement('div', {
    className: 'dsh-invest-instrument-switcher',
    'data-testid': 'instrument-detail-switcher',
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      swiped.current = false;
      swipe.current = { x: event.clientX, y: event.clientY };
    },
    onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => {
      const origin = swipe.current;
      swipe.current = undefined;
      if (origin === undefined) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy)) return;
      swiped.current = true;
      reportToHost('ui.instrument.pager', { direction: dx < 0 ? 'next' : 'prev', from: detailSymbolOf(ctx.target) });
      ctx.pager(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => { swipe.current = undefined; },
    onClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => {
      if (swiped.current && event.detail > 0) event.stopPropagation();
    },
  },
  ctx.chrome.pager ? parts.pager('prev') : null,
  createElement('div', {
    ref: identity,
    className: 'dsh-invest-instrument-identity',
    'data-testid': 'instrument-detail-identity',
  },
  ctx.chrome.chart !== false && ctx.target.market === 'prediction'
    ? createElement('span', { 'data-prediction-symbol-slot': true }) : null,
  parsed.venue && ctx.target.market !== 'prediction' && ctx.visible
    ? createElement(MarketMenu, {
      key: instrumentRefKey({ ...parsed, market: ctx.target.market }),
      name, meta, ctx, venue: parsed.venue, t: props.translate, anchorRef: identity,
    })
    : createElement(Fragment, null, createElement('strong', { className: 'dsh-invest-instrument-name', title: name }, name), meta)),
  ctx.chrome.pager ? parts.pager('next') : null),
  createElement('div', {
    className: 'dsh-invest-instrument-header-price',
    'data-testid': 'instrument-detail-header-price',
  }, parts.price()),
  ctx.chrome.search || Children.toArray(actions).length === 0 ? parts.search() : null,
  actions, parts.accessory);
}
