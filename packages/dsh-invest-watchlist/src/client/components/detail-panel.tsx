/**
 * 详情面板:概览 / 分时 / 派生「日 K」+ 插件注入的 tab。
 *
 * 概览只画行情**真的**给了的字段:缺的是 `—`,不是 0,也不是一条编出来的五档盘口。
 * 编出来的盘口比空白更糟 —— 它看起来像交易所的深度,而用户会照着它挂单。
 *
 * 「日 K」是从 48 点分时收盘价派生的视图(没有开高低量),所以它带 `detail.derived`
 * 标注:宁可让用户知道这几根蜡烛是算出来的,也不要让它看起来像真实的日线。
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
import { formatCompact, formatPrice, formatSigned } from '../grid.ts';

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
const OVERVIEW = 'detail:overview';
const INTRADAY = 'detail:intraday';
const DAILY = 'detail:daily';

/** 缺失值的占位。 */
const MISSING = '—';

/** 概览里一行。 */
interface OverviewRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

/**
 * 一个时间戳:同一天只写时分秒,跨天才带上月日。
 *
 * 只写时分秒会让「昨天的日线收盘」看起来像今天刚成交;`asOf` 是 bar 的时间,退回
 * 日线时它就是几小时甚至一天前。
 * @param at - 要显示的时间(epoch ms)。
 * @param ref - 参照时刻(取数时间)。
 * @param locale - 插件语言。
 * @returns 可读时间;缺失时 `—`。
 */
function formatStamp(at: number | undefined, ref: number | undefined, locale: string): string {
  if (at === undefined || !Number.isFinite(at)) return MISSING;
  const zone = locale === 'zh' ? 'zh-CN' : 'en-US';
  const date = new Date(at);
  const hasRef = ref !== undefined && Number.isFinite(ref);
  const sameDay = hasRef && new Date(ref).toDateString() === date.toDateString();
  if (!hasRef || sameDay) {
    return date.toLocaleTimeString(zone, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  }
  return date.toLocaleString(zone, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * 概览行:前收 / 开 / 高 / 低 / 量 / 额 / 更新时间。
 *
 * 量额走紧凑记法(由语言决定 `150M` 还是 `1.5亿`),价格走两位/四位小数 —— 与
 * 主表的数字是同一套格式化函数,同一份数据在两处不会显示成两个样子。
 * @param quote - 行情(可缺席)。
 * @param t - 翻译。
 * @param locale - 插件语言。
 * @returns 七行。
 */
function overviewRows(quote: WatchlistQuote | undefined, t: Translate, locale: string): OverviewRow[] {
  const price = (value: number | undefined): string => formatPrice(value, locale);
  const compact = (value: number | undefined): string => formatCompact(value, locale);
  return [
    { key: 'prevClose', label: t('detail.prevClose'), value: price(quote?.prevClose) },
    { key: 'open', label: t('detail.open'), value: price(quote?.open) },
    { key: 'high', label: t('detail.high'), value: price(quote?.high) },
    { key: 'low', label: t('detail.low'), value: price(quote?.low) },
    { key: 'volume', label: t('detail.volumeLabel'), value: compact(quote?.volume) },
    { key: 'amount', label: t('detail.amount'), value: compact(quote?.amount) },
    {
      key: 'updated',
      label: t('detail.updated'),
      value: formatStamp(quote?.asOf, quote?.fetchedAt, locale),
    },
  ];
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
  const [active, setActive] = useState<string>(OVERVIEW);
  const { item, quote, t, locale } = props;
  if (item === undefined) {
    return createElement('section', { className: 'dsh-invest-watchlist-detail' },
      createElement('div', { className: 'dsh-invest-watchlist-detail-empty' }, t('detail.empty')));
  }
  const display = displayNameOf(item, quote, props.labels);
  const venue = display.market?.trim().toUpperCase();
  /*
   * 身份写两段:第一行是名称(行情来源的名称就是 ticker),第二行只在它**带来信息**
   * 时出现 —— `venue · ticker`,或者名称与代码不同时的代码。行情来源的 name 就是
   * ticker,所以旧版把同一串写两遍;那是在浪费一行,也在暗示那里有两个标的。
   */
  const identity = venue === undefined || venue === ''
    ? (display.code === display.name ? undefined : display.code)
    : `${venue} · ${display.code}`;
  const tabs: Array<{ id: string; title: string }> = [
    { id: OVERVIEW, title: t('detail.overview') },
    { id: INTRADAY, title: t('detail.intraday') },
    { id: DAILY, title: t('detail.daily') },
    ...props.tabs.map((tab) => ({
      id: tab.id,
      title: typeof tab.title === 'function' ? tab.title() : tab.title,
    })),
  ];
  const current = tabs.some((tab) => tab.id === active) ? active : OVERVIEW;

  let body: ReactNode;
  if (current === OVERVIEW) {
    const rows = overviewRows(quote, t, locale);
    /*
     * 概览是「这一屏的全部事实」:场所在最上面,然后是价格与涨跌,再是七行明细。
     * 价格**只**出现在这里 —— 放在标题行会让「分时/日 K」tab 顶着一个与当前视图
     * 无关的价格,也让标题行同时承担身份与行情两件事。
     */
    body = createElement('div', { 'data-testid': 'detail-overview' },
      createElement('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        venue === undefined || venue === ''
          ? null
          : createElement('span', {
            className: 'dsh-invest-watchlist-detail-venue',
            'data-testid': 'detail-venue',
            style: {
              padding: '1px 6px',
              border: '1px solid var(--wl-border)',
              borderRadius: '4px',
              color: 'var(--wl-text-mute)',
              fontSize: '10px',
              letterSpacing: '0.04em',
            },
          }, venue)),
      quote === undefined
        ? createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('detail.noQuote'))
        : createElement('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
          createElement('span', {
            className: 'dsh-invest-watchlist-detail-price',
            'data-testid': 'detail-price',
            style: {
              color: quote.pct >= 0 ? 'var(--wl-up)' : 'var(--wl-down)',
              fontSize: '20px',
              fontWeight: 600,
              lineHeight: '1.3',
            },
          }, formatPrice(quote.price, locale)),
          createElement('span', {
            'data-testid': 'detail-change',
            style: {
              color: quote.pct >= 0 ? 'var(--wl-up)' : 'var(--wl-down)',
              fontVariantNumeric: 'tabular-nums',
            },
          }, formatSigned(quote.pct, locale, '%'), ' ', formatSigned(quote.chg, locale))),
      createElement('div', { style: { marginTop: '4px' } },
        ...rows.map((row) => createElement('div', {
          key: row.key,
          className: 'dsh-invest-watchlist-detail-row',
          'data-row': row.key,
          style: {
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '12px',
            lineHeight: '1.7',
          },
        },
        createElement('span', {
          className: 'dsh-invest-watchlist-hint',
          style: { marginTop: 0 },
        }, row.label),
        createElement('span', { style: { fontVariantNumeric: 'tabular-nums' } }, row.value)))));
  } else if (current === INTRADAY) {
    body = createElement(IntradayChart, {
      values: quote?.spark ?? [],
      up: (quote?.pct ?? 0) >= 0,
      t,
    });
  } else if (current === DAILY) {
    body = createElement('div', null,
      createElement(DailyChart, { values: quote?.spark ?? [], t }),
      createElement('div', { className: 'dsh-invest-watchlist-hint' }, t('detail.derived')));
  } else {
    const tab = props.tabs.find((one) => one.id === current);
    body = tab === undefined
      ? null
      : safeRender(() => tab.render({ item, ...(quote === undefined ? {} : { quote }) }), t);
  }

  return createElement('section', { className: 'dsh-invest-watchlist-detail', 'aria-label': t('detail.overview') },
    createElement('div', { className: 'dsh-invest-watchlist-detail-title' },
      createElement('span', {
        className: 'dsh-invest-watchlist-detail-name',
        'data-testid': 'detail-title',
      }, display.name),
      identity === undefined
        ? null
        : createElement('span', {
          className: 'dsh-invest-watchlist-hint',
          'data-testid': 'detail-identity',
          style: { marginTop: 0 },
        }, identity),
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
