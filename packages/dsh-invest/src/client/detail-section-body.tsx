/**
 * 标的详情四段内容的纯渲染器：资讯 / 公告 / 简况 / 盘口。
 *
 * 与壳无关：只认 `DetailSectionState` 与回调。旧的 Vela 面板与新的详情实例
 * 共用这一份，避免两套 loading/error/empty 文案漂移。
 *
 * @module dsh-invest/client/detail-section-body
 */

import { createElement, useEffect, useState, type ReactNode } from 'react';
import type {
  DetailSection,
  ProfileDocument,
  ProfileSection,
} from '../shared/detail.ts';
import {
  formatAmount,
  formatDateTime,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatVolume,
} from './detail-format.ts';
import {
  copy,
  depthOf,
  newsOf,
  profileOf,
  type DetailSectionState,
} from './detail-model.ts';

/** 失败卡。 */
function ErrorBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  return createElement('div', {
    className: 'dsh-invest-detail-state dsh-invest-detail-error',
    'data-testid': 'stock-detail-error',
    role: 'alert',
  },
  createElement('span', null, props.state.message ?? copy(props.locale, '读取失败。', 'Could not load.')),
  props.state.code === undefined ? null : createElement('span', { className: 'dsh-invest-detail-code' }, props.state.code),
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-retry',
    'data-testid': 'stock-detail-retry',
    onClick: props.onRetry,
  }, copy(props.locale, '重试', 'Retry')));
}

/** 一条 16px 线性图标（不引入图标库）。 */
function NewsIcon(kind: 'news' | 'clock' | 'external'): ReactNode {
  const paths = kind === 'news'
    ? [
      createElement('path', { key: 'a', d: 'M3 3.5h7.5A1.5 1.5 0 0 1 12 5v7.5H4.5A2.5 2.5 0 0 1 2 10V4.5A1 1 0 0 1 3 3.5Z' }),
      createElement('path', { key: 'b', d: 'M4.5 6.5h5M4.5 9h3.5' }),
    ]
    : kind === 'clock'
      ? [
        createElement('circle', { key: 'a', cx: '8', cy: '8', r: '5.5' }),
        createElement('path', { key: 'b', d: 'M8 4.8v3.4l2.2 1.3' }),
      ]
      : [
        createElement('path', { key: 'a', d: 'M6.5 3.5h6v6M12 4 8 8' }),
        createElement('path', { key: 'b', d: 'M11.5 9.5v2A1.5 1.5 0 0 1 10 13H4.5A1.5 1.5 0 0 1 3 11.5V6a1.5 1.5 0 0 1 1.5-1.5h2' }),
      ];
  return createElement('svg', {
    className: `dsh-invest-detail-news-icon dsh-invest-detail-news-icon-${kind}`,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.3,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }, ...paths);
}

/** 新闻列表。 */
function NewsBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onMore: () => void;
}): ReactNode {
  const { state, locale, onRetry, onMore } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取资讯…', 'Loading news…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '暂无相关资讯。', 'No news yet.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const feed = newsOf(state);
  if (feed === undefined) return null;
  return createElement('div', { className: 'dsh-invest-detail-news' },
    createElement('div', { className: 'dsh-invest-detail-news-list', 'data-testid': 'stock-detail-news-list' },
      ...feed.items.map((item) => {
        const external = item.url !== undefined && /^https?:\/\//i.test(item.url);
        const content = [
          createElement('div', { className: 'dsh-invest-detail-news-top', key: 'top' },
            createElement('span', { className: 'dsh-invest-detail-news-source' },
              createElement('span', { className: 'dsh-invest-detail-news-source-icon' }, NewsIcon('news')),
              createElement('span', null, item.source)),
            createElement('span', { className: 'dsh-invest-detail-news-time' },
              NewsIcon('clock'),
              createElement('span', null, formatRelativeTime(item.publishedAt)))),
          createElement('span', { className: 'dsh-invest-detail-news-title', key: 't' }, item.title),
          item.summary === undefined ? null : createElement('span', { className: 'dsh-invest-detail-news-summary', key: 's' }, item.summary),
          external ? createElement('span', { className: 'dsh-invest-detail-news-arrow', key: 'arrow' }, NewsIcon('external')) : null,
        ];
        return external
          ? createElement('a', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
            href: item.url,
            target: '_blank',
            rel: 'noopener noreferrer',
          }, ...content)
          : createElement('div', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
          }, ...content);
      })),
    state.nextCursor === undefined ? null : createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-more',
      'data-testid': 'stock-detail-news-more',
      onClick: onMore,
    }, copy(locale, '加载更多', 'Load more')));
}

/** 把 "1,234.5亿" / "12.3%" 读成可比较的数；百分比保留原值。 */
function numberOfText(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.replace(/[，,]/g, '').trim();
  if (text === '' || text === '—') return undefined;
  const match = /(-?\d+(?:\.\d+)?)/.exec(text);
  if (match === null) return undefined;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return undefined;
  if (text.includes('亿')) return base * 1e8;
  if (text.includes('万')) return base * 1e4;
  if (text.includes('千')) return base * 1e3;
  return base;
}

/** 对数柱高：营收和净利差几个数量级时也能看出趋势。 */
function barHeight(value: number | undefined, max: number): string {
  if (value === undefined) return '0%';
  const magnitude = Math.log10(Math.abs(value) + 1) / Math.log10(max + 1);
  return `${Math.max(3, Math.min(100, magnitude * 100)).toFixed(1)}%`;
}

/** 简况顶部 KPI：从财务/行情 facts 里挑 3–4 个最关键的数字。 */
function profileKpis(sections: readonly ProfileSection[]): readonly { readonly label: string; readonly value: string }[] {
  const financials = sections.find((one) => one.id === 'financials');
  if (financials?.kind === 'table' && financials.rows.length > 0) {
    const row = financials.rows[0]!;
    const pick = (index: number): { label: string; value: string } | undefined => {
      const label = financials.columns[index];
      const value = row[index];
      return label === undefined || value === undefined || value === '—' ? undefined : { label, value };
    };
    const out = [pick(1), pick(3), pick(7), pick(8)].filter((one): one is { label: string; value: string } => one !== undefined);
    if (out.length >= 2) return out;
  }
  const market = sections.find((one) => one.id === 'asset-market' || one.id === 'coin-market' || one.id === 'fund-size');
  if (market?.kind === 'facts') {
    return market.facts.filter((one) => one.value !== '—').slice(0, 4);
  }
  return [];
}

/** 财务柱状图：营业收入 / 归母净利润。 */
function FinancialBars(props: {
  readonly section: Extract<ProfileSection, { kind: 'table' }>;
  readonly locale: 'zh' | 'en';
}): ReactNode {
  const rows = props.section.rows.slice().reverse();
  const values = rows.map((row) => ({
    label: row[0] ?? '',
    revenue: numberOfText(row[1]),
    profit: numberOfText(row[3]),
  })).filter((one) => one.revenue !== undefined || one.profit !== undefined);
  if (values.length < 2) return null;
  const max = Math.max(...values.flatMap((one) => [one.revenue ?? 0, one.profit ?? 0]).map((one) => Math.abs(one)), 1);
  return createElement('div', { className: 'dsh-invest-detail-profile-chart', 'data-testid': 'stock-detail-financial-chart' },
    createElement('div', { className: 'dsh-invest-detail-profile-legend' },
      createElement('span', { className: 'is-revenue' }, props.section.columns[1] ?? copy(props.locale, '营收', 'Revenue')),
      createElement('span', { className: 'is-profit' }, props.section.columns[3] ?? copy(props.locale, '净利', 'Profit'))),
    createElement('div', { className: 'dsh-invest-detail-profile-bars' },
      ...values.map((one, index) => createElement('div', { className: 'dsh-invest-detail-profile-bar-row', key: `${one.label}-${index}` },
        createElement('span', { className: 'dsh-invest-detail-profile-bar-label', title: one.label }, one.label),
        createElement('span', { className: 'dsh-invest-detail-profile-bar-pair' },
          createElement('span', { className: 'dsh-invest-detail-profile-bar-track' },
            createElement('span', { className: 'dsh-invest-detail-profile-bar-fill is-revenue', style: { height: barHeight(one.revenue, max) }, title: one.revenue === undefined ? '—' : String(one.revenue) })),
          createElement('span', { className: 'dsh-invest-detail-profile-bar-track' },
            createElement('span', { className: 'dsh-invest-detail-profile-bar-fill is-profit', style: { height: barHeight(one.profit, max) }, title: one.profit === undefined ? '—' : String(one.profit) })))))));
}

/** 主营构成：占比条。 */
function CompositionBars(props: {
  readonly section: Extract<ProfileSection, { kind: 'table' }>;
}): ReactNode {
  const rows = props.section.rows.slice(0, 10).map((row) => ({
    label: [row[0], row[1]].filter((one) => one !== undefined && one !== '—' && one !== '').join(' · '),
    share: numberOfText(row[3]),
  })).filter((one) => one.share !== undefined && one.share > 0);
  if (rows.length === 0) return null;
  return createElement('div', { className: 'dsh-invest-detail-profile-chart', 'data-testid': 'stock-detail-business-chart' },
    ...rows.map((one, index) => createElement('div', { className: 'dsh-invest-detail-profile-composition-row', key: `${one.label}-${index}` },
      createElement('span', { className: 'dsh-invest-detail-profile-composition-label', title: one.label }, one.label),
      createElement('span', { className: 'dsh-invest-detail-profile-composition-track' },
        createElement('span', { className: 'dsh-invest-detail-profile-composition-fill', style: { width: `${Math.min(100, one.share!)}%` } })),
      createElement('span', { className: 'dsh-invest-detail-profile-composition-value' }, `${one.share!.toFixed(2)}%`))));
}

/** 简况里的适度可视化；未知 section 返回 null（仍显示原表格）。 */
function ProfileVisual(props: {
  readonly section: ProfileSection;
  readonly locale: 'zh' | 'en';
}): ReactNode {
  if (props.section.kind !== 'table') return null;
  if (props.section.id === 'financials') return FinancialBars({ section: props.section, locale: props.locale });
  if (props.section.id === 'business') return CompositionBars({ section: props.section });
  if (props.section.id === 'forecast') return FinancialBars({ section: props.section, locale: props.locale });
  return null;
}

/** 一段简况。 */
function ProfileSectionView(props: {
  readonly section: ProfileSection;
  readonly locale: 'zh' | 'en';
  readonly open: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const { section, locale, open, onToggle } = props;
  const body = section.kind === 'facts'
    ? createElement('dl', { className: 'dsh-invest-detail-facts' },
      ...section.facts.map((fact) => createElement('div', { className: 'dsh-invest-detail-fact', key: fact.label },
        createElement('dt', null, fact.label),
        createElement('dd', null, fact.value))))
    : section.kind === 'table'
      ? createElement('div', { className: 'dsh-invest-detail-table-wrap' },
        createElement('table', { className: 'dsh-invest-detail-table' },
          createElement('thead', null, createElement('tr', null, ...section.columns.map((col) => createElement('th', { key: col }, col)))),
          createElement('tbody', null, ...section.rows.map((row, index) => createElement('tr', { key: `${section.id}-${index}` },
            ...row.map((cell, at) => createElement('td', { key: `${index}-${at}` }, cell)))))))
      : createElement('p', { className: 'dsh-invest-detail-text' }, section.text);
  return createElement('section', {
    className: 'dsh-invest-detail-section',
    'data-testid': `stock-detail-section-${section.id}`,
    'data-open': open ? '1' : '0',
  },
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-section-toggle',
    'data-testid': 'stock-detail-section-toggle',
    'aria-expanded': open ? 'true' : 'false',
    onClick: onToggle,
  }, section.title),
  open ? createElement('div', { className: 'dsh-invest-detail-section-body' },
    ProfileVisual({ section, locale }),
    body) : null);
}

/** 简况。 */
function ProfileBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取简况…', 'Loading profile…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '该标的暂无可展示的简况。', 'No profile for this instrument.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const doc = profileOf(state);
  if (doc === undefined) return null;
  return createElement(ProfileDocumentView, { doc, locale, onRetry });
}

/** 简况文档（拆出来是因为折叠状态要跟着文档变）。 */
function ProfileDocumentView(props: {
  readonly doc: ProfileDocument;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { doc, locale, onRetry } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(doc.sections.slice(0, 3).map((one) => one.id)));
  const [allOpen, setAllOpen] = useState(false);
  useEffect(() => {
    setOpen(new Set(doc.sections.slice(0, 3).map((one) => one.id)));
    setAllOpen(false);
  }, [doc]);
  const toggle = (id: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = (): void => {
    if (allOpen) setOpen(new Set());
    else setOpen(new Set(doc.sections.map((one) => one.id)));
    setAllOpen((value) => !value);
  };
  const kpis = profileKpis(doc.sections);
  return createElement('div', { className: 'dsh-invest-detail-profile', 'data-testid': 'stock-detail-profile' },
    doc.subtitle === undefined ? null : createElement('p', { className: 'dsh-invest-detail-subtitle' }, doc.subtitle),
    kpis.length === 0 ? null : createElement('div', { className: 'dsh-invest-detail-profile-kpis', 'data-testid': 'stock-detail-profile-kpis' },
      ...kpis.map((one) => createElement('div', { className: 'dsh-invest-detail-profile-kpi', 'data-testid': 'stock-detail-profile-kpi', key: one.label },
        createElement('span', { className: 'dsh-invest-detail-profile-kpi-label' }, one.label),
        createElement('strong', { className: 'dsh-invest-detail-profile-kpi-value' }, one.value)))),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-expand',
      'data-testid': 'stock-detail-expand-all',
      onClick: toggleAll,
    }, allOpen ? copy(locale, '全部收起', 'Collapse all') : copy(locale, '全部展开', 'Expand all')),
    ...doc.sections.map((section) => createElement(ProfileSectionView, {
      key: section.id,
      section,
      locale,
      open: open.has(section.id),
      onToggle: () => { toggle(section.id); },
    })),
    ...(doc.warnings ?? []).map((warning, index) => createElement('div', {
      key: `warning-${index}`,
      className: 'dsh-invest-detail-warning',
      'data-testid': 'stock-detail-warning',
      role: 'status',
    },
    warning,
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-retry',
      'data-testid': 'stock-detail-retry',
      onClick: onRetry,
    }, copy(locale, '重试', 'Retry')))));
}

/** 一档。 */
function DepthRow(props: {
  readonly side: 'ask' | 'bid';
  readonly level: number;
  readonly price?: number;
  readonly volume?: number;
  readonly maxVolume: number;
  readonly tone: string;
}): ReactNode {
  const { side, level, price, volume, maxVolume, tone } = props;
  const width = volume !== undefined && maxVolume > 0 ? Math.min(100, (volume / maxVolume) * 100) : 0;
  return createElement('div', {
    className: 'dsh-invest-detail-depth-row',
    'data-testid': `stock-detail-${side}-${level}`,
    'data-side': side,
  },
  createElement('span', { className: 'dsh-invest-detail-depth-label' }, `${side === 'ask' ? '卖' : '买'}${level}`),
  createElement('span', { className: 'dsh-invest-detail-depth-price', style: { color: tone } }, price === undefined ? '—' : formatPrice(price)),
  createElement('span', { className: 'dsh-invest-detail-depth-volume' }, volume === undefined ? '—' : formatVolume(volume)),
  createElement('span', { className: 'dsh-invest-detail-depth-bar', style: { width: `${width}%` } }));
}

/** 盘口。 */
function DepthBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取盘口…', 'Loading depth…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '暂无盘口数据。', 'No depth yet.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const snapshot = depthOf(state);
  if (snapshot === undefined) return null;
  const maxVolume = Math.max(0, ...snapshot.bids.map((one) => one.volume), ...snapshot.asks.map((one) => one.volume));
  const up = snapshot.last !== undefined && snapshot.prevClose !== undefined && snapshot.last >= snapshot.prevClose;
  const tone = up ? 'var(--dsh-detail-up)' : 'var(--dsh-detail-down)';
  const asks = Array.from({ length: Math.max(5, snapshot.asks.length) }, (_, index) => snapshot.asks[index]);
  const bids = Array.from({ length: Math.max(5, snapshot.bids.length) }, (_, index) => snapshot.bids[index]);
  return createElement('div', { className: 'dsh-invest-detail-depth', 'data-testid': 'stock-detail-depth' },
    createElement('div', { className: 'dsh-invest-detail-stats' },
      ...[
        ['最新', formatPrice(snapshot.last), tone],
        ['涨跌', formatPercent(snapshot.changePct), tone],
        ['今开', formatPrice(snapshot.open), undefined],
        ['昨收', formatPrice(snapshot.prevClose), undefined],
        ['最高', formatPrice(snapshot.high), undefined],
        ['最低', formatPrice(snapshot.low), undefined],
        ['成交量', formatVolume(snapshot.volume), undefined],
        ['成交额', formatAmount(snapshot.turnover), undefined],
        ['换手率', formatPercent(snapshot.turnoverRate), undefined],
      ].map(([label, value, color]) => createElement('div', { className: 'dsh-invest-detail-stat', key: label },
        createElement('span', { className: 'dsh-invest-detail-stat-label' }, label),
        createElement('span', {
          className: 'dsh-invest-detail-stat-value',
          ...(label === '最新' ? { 'data-testid': 'stock-detail-last', style: { color } } : {}),
          ...(label === '涨跌' ? { 'data-testid': 'stock-detail-change', style: { color } } : {}),
        }, value)))),
    createElement('div', { className: 'dsh-invest-detail-ladder' },
      ...asks.slice().reverse().map((level, index) => DepthRow({
        side: 'ask',
        level: asks.length - index,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone,
      })),
      createElement('div', { className: 'dsh-invest-detail-depth-mid', 'data-testid': 'stock-detail-depth-mid' },
        createElement('span', null, snapshot.last === undefined ? '—' : formatPrice(snapshot.last)),
        createElement('span', { 'data-testid': 'stock-detail-depth-time' },
          formatDateTime(state.asOf, snapshot.timezone))),
      ...bids.map((level, index) => DepthRow({
        side: 'bid',
        level: index + 1,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone,
      }))),
    snapshot.stale === true
      ? createElement('div', { className: 'dsh-invest-detail-stale', 'data-testid': 'stock-detail-stale' },
        snapshot.note ?? copy(locale, '非实时行情。', 'Not a live quote.'))
      : null);
}

/** 内容区。 */
export function DetailSectionBody(props: {
  readonly tab: DetailSection;
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onMore: () => void;
}): ReactNode {
  // 公告与资讯同形状（`NewsFeed`），共用同一个渲染器；只有 section 不同。
  if (props.tab === 'news' || props.tab === 'announcements') return NewsBody(props);
  if (props.tab === 'profile') return ProfileBody(props);
  return DepthBody(props);
}
