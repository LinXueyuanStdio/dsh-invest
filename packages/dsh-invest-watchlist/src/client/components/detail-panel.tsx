/**
 * 详情面板:内建「盘口 / 分时 / 日 K」+ 插件注入的 tab。
 *
 * 盘口与日 K 是**从行情派生的模拟视图**(行情本身可能来自任何 provider),所以
 * 两者都带「模拟」标注 —— 宁可让用户知道这一屏不是真实盘口,也不要让它看起来
 * 像真的。分时直接画 `quote.spark`(host 给的 48 点)。
 *
 * @module dsh-invest-watchlist/client/components/detail-panel
 */

import { createElement, useState, type ReactElement, type ReactNode } from 'react';
import type {
  WatchlistDetailTabContribution,
  WatchlistItem,
  WatchlistLabel,
  WatchlistQuote,
} from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import type { WatchlistScopeKind } from '../api.ts';
import { displayNameOf } from '../query.ts';

/** props。 */
export interface DetailPanelProps {
  readonly item?: WatchlistItem;
  readonly quote?: WatchlistQuote;
  readonly labels?: Readonly<Record<string, WatchlistLabel>>;
  readonly tabs: readonly WatchlistDetailTabContribution[];
  readonly t: Translate;
  readonly locale: string;
  readonly colorScheme: WatchlistScopeKind | string;
}

/** 内建 tab id。 */
const BOOK = 'detail:book';
const INTRADAY = 'detail:intraday';
const DAILY = 'detail:daily';

/** 五档价格(确定性的,基于当前价)。 */
function bookLevels(price: number, pct: number): Array<{ side: 'bid' | 'ask'; level: number; price: number; volume: number }> {
  const step = Math.max(0.01, price * 0.0006);
  const levels: Array<{ side: 'bid' | 'ask'; level: number; price: number; volume: number }> = [];
  for (let level = 1; level <= 5; level += 1) {
    levels.push({ side: 'ask', level, price: price + step * level, volume: 20 + (level * 37) % 700 });
  }
  for (let level = 1; level <= 5; level += 1) {
    levels.push({ side: 'bid', level, price: Math.max(0.01, price - step * level), volume: 20 + (level * 53) % 700 });
  }
  void pct;
  return levels;
}

/** 分时折线。 */
function IntradayChart(props: { values: readonly number[]; up: boolean; t: Translate }): ReactElement {
  if (props.values.length < 2) {
    return createElement('div', { className: 'dsh-invest-watchlist-hint' }, props.t('detail.noSpark'));
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of props.values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min || 1;
  const width = 320;
  const height = 72;
  const points = props.values.map((value, index) =>
    `${((index / (props.values.length - 1)) * width).toFixed(1)},${(height - ((value - min) / span) * height).toFixed(1)}`).join(' ');
  const color = props.up ? 'var(--wl-up)' : 'var(--wl-down)';
  return createElement('svg', {
    className: 'dsh-invest-watchlist-spark',
    viewBox: `0 0 ${width} ${height}`,
    preserveAspectRatio: 'none',
    role: 'img',
    'aria-label': props.t('detail.intraday'),
  }, createElement('polyline', {
    points,
    fill: 'none',
    stroke: color,
    strokeWidth: 1.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }));
}

/** 日 K(从 spark 派生 OHLC,8 根)。 */
function DailyChart(props: { values: readonly number[]; t: Translate }): ReactElement {
  if (props.values.length < 8) {
    return createElement('div', { className: 'dsh-invest-watchlist-hint' }, props.t('detail.noSpark'));
  }
  const bucket = Math.floor(props.values.length / 8);
  const candles = Array.from({ length: 8 }, (_, index) => {
    const slice = props.values.slice(index * bucket, (index + 1) * bucket);
    const open = slice[0] ?? 0;
    const close = slice.at(-1) ?? open;
    const high = Math.max(...slice);
    const low = Math.min(...slice);
    return { open, close, high, low };
  });
  const min = Math.min(...candles.map((candle) => candle.low));
  const max = Math.max(...candles.map((candle) => candle.high));
  const span = max - min || 1;
  const width = 320;
  const height = 72;
  const slot = width / candles.length;
  const y = (value: number): number => height - ((value - min) / span) * height;
  return createElement('svg', {
    className: 'dsh-invest-watchlist-spark',
    viewBox: `0 0 ${width} ${height}`,
    preserveAspectRatio: 'none',
    role: 'img',
    'aria-label': props.t('detail.daily'),
  }, ...candles.map((candle, index) => {
    const x = index * slot + slot / 2;
    const up = candle.close >= candle.open;
    const color = up ? 'var(--wl-up)' : 'var(--wl-down)';
    return createElement('g', { key: index },
      createElement('line', { x1: x, x2: x, y1: y(candle.high), y2: y(candle.low), stroke: color, strokeWidth: 1 }),
      createElement('rect', {
        x: x - slot * 0.28,
        width: slot * 0.56,
        y: Math.min(y(candle.open), y(candle.close)),
        height: Math.max(1, Math.abs(y(candle.close) - y(candle.open))),
        fill: color,
      }));
  }));
}

/** 安全渲染插件 tab:一次抛错只让这个 tab 显示错误,不带走整页。 */
function safeRender(render: () => ReactNode, t: Translate): ReactNode {
  try {
    return render();
  } catch {
    return createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('error.unavailable'));
  }
}

/**
 * 详情面板。
 * @param props - 选中行、行情、注入 tab 与翻译。
 * @returns 面板节点。
 */
export function DetailPanel(props: DetailPanelProps): ReactElement {
  const [active, setActive] = useState<string>(BOOK);
  const { item, quote, t } = props;
  if (item === undefined) {
    return createElement('section', { className: 'dsh-invest-watchlist-detail' },
      createElement('div', { className: 'dsh-invest-watchlist-detail-empty' }, t('detail.empty')));
  }
  const display = displayNameOf(item, quote, props.labels);
  const tabs: Array<{ id: string; title: string }> = [
    { id: BOOK, title: t('detail.book') },
    { id: INTRADAY, title: t('detail.intraday') },
    { id: DAILY, title: t('detail.daily') },
    ...props.tabs.map((tab) => ({
      id: tab.id,
      title: typeof tab.title === 'function' ? tab.title() : tab.title,
    })),
  ];
  const current = tabs.some((tab) => tab.id === active) ? active : BOOK;

  let body: ReactNode;
  if (current === BOOK) {
    if (quote === undefined) {
      body = createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('detail.noQuote'));
    } else {
      const levels = bookLevels(quote.price, quote.pct);
      const row = (level: { side: 'bid' | 'ask'; level: number; price: number; volume: number }): ReactElement =>
        createElement('div', {
          key: `${level.side}${level.level}`,
          className: 'dsh-invest-watchlist-book-row',
          'data-side': level.side,
          'data-level': level.level,
        },
        createElement('span', null, level.side === 'ask' ? t('detail.ask') : t('detail.bid')),
        createElement('span', {
          className: `dsh-invest-watchlist-book-price ${level.side === 'ask' ? 'is-up' : 'is-down'}`,
        }, level.price.toFixed(2)),
        createElement('span', null, `${props.t('detail.volume')} ${level.volume}`));
      body = createElement('div', null,
        createElement('div', { className: 'dsh-invest-watchlist-book' },
          createElement('div', { className: 'dsh-invest-watchlist-book-side' }, ...levels.filter((one) => one.side === 'ask').map(row)),
          createElement('div', { className: 'dsh-invest-watchlist-book-side' }, ...levels.filter((one) => one.side === 'bid').map(row))),
        createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('detail.simulated')));
    }
  } else if (current === INTRADAY) {
    body = createElement(IntradayChart, {
      values: quote?.spark ?? [],
      up: (quote?.pct ?? 0) >= 0,
      t,
    });
  } else if (current === DAILY) {
    body = createElement('div', null,
      createElement(DailyChart, { values: quote?.spark ?? [], t }),
      createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('detail.simulated')));
  } else {
    const tab = props.tabs.find((one) => one.id === current);
    body = tab === undefined
      ? null
      : safeRender(() => tab.render({ item, ...(quote === undefined ? {} : { quote }) }), t);
  }

  return createElement('section', { className: 'dsh-invest-watchlist-detail', 'aria-label': t('detail.book') },
    createElement('div', { className: 'dsh-invest-watchlist-detail-title' },
      createElement('span', { className: 'dsh-invest-watchlist-detail-name' }, display.name),
      createElement('span', { className: 'dsh-invest-watchlist-hint' }, display.code),
      quote === undefined
        ? null
        : createElement('span', {
          className: 'dsh-invest-watchlist-detail-price',
          style: { color: quote.pct >= 0 ? 'var(--wl-up)' : 'var(--wl-down)' },
        }, `${quote.price.toFixed(2)} · ${quote.pct >= 0 ? '+' : ''}${quote.pct.toFixed(2)}%`),
      item.note === undefined ? null : createElement('span', { className: 'dsh-invest-watchlist-hint' }, item.note)),
    createElement('div', { className: 'dsh-invest-watchlist-detail-tabs' },
      ...tabs.map((tab) => createElement('button', {
        key: tab.id,
        type: 'button',
        className: `dsh-invest-watchlist-detail-tab${tab.id === current ? ' is-active' : ''}`,
        'aria-pressed': tab.id === current,
        onClick: () => setActive(tab.id),
      }, tab.title))),
    body);
}
