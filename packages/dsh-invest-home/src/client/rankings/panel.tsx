/**
 * 一条榜的面板：挂载插件组件，交给它 `renderDefault`（首页的通用列表）。
 *
 * @module dsh-invest-home/client/rankings/panel
 */

import type { HomeOpenTarget } from '../../shared/cards.ts';
import {
  createElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeRankingView } from '../../shared/rankings.ts';
import type { CardCache } from '../discover/cache.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';
import { SurfaceBoundary } from '../surface-boundary.tsx';
import { useRankingFeed } from './feed.ts';
import { formatRankingValue, localizedText, toneOf } from './format.ts';
import type {
  RankingEntry,
  RankingPanelComponent,
  RankingPanelProps,
  RankingRow,
} from './types.ts';

/** 面板入参。 */
export interface RankingPanelHostProps {
  readonly entry: RankingEntry;
  readonly component: RankingPanelComponent;
  readonly pageActive: boolean;
  readonly categoryActive: boolean;
  readonly view?: HomeRankingView;
  readonly cache?: CardCache;
  readonly locale?: string;
  readonly data?: InvestDataApi;
  readonly openInstrument: (target: string | HomeOpenTarget, template?: string, name?: string) => void;
}

function dictOf(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale?.toLowerCase().startsWith('en') === true ? DICT_EN : DICT_ZH;
}

function clockOf(asOf: number): string {
  const date = new Date(asOf);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function interp(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match: string, name: string) =>
    (Object.hasOwn(params, name) ? String(params[name]) : match));
}

function Row(props: {
  readonly row: RankingRow;
  readonly index: number;
  readonly entry: RankingEntry;
  readonly locale?: string;
  readonly openInstrument: (target: string | HomeOpenTarget, template?: string, name?: string) => void;
}): ReactElement {
  const { row, index, entry, locale, openInstrument } = props;
  const body = [
    createElement('span', {
      key: 'rank',
      className: 'dsh-invest-home-ranking-rank',
      'data-tier': index < 3 ? 'top' : undefined,
    }, index + 1),
    createElement('span', { key: 'identity', className: 'dsh-invest-home-ranking-identity' },
      createElement('span', { className: 'dsh-invest-home-ranking-name-line' },
        createElement('span', { className: 'dsh-invest-home-ranking-name', title: row.name }, row.name),
        row.code === undefined
          ? null
          : createElement('span', { className: 'dsh-invest-home-ranking-code' }, row.code)),
      row.subtitle === undefined
        ? null
        : createElement('span', {
          className: 'dsh-invest-home-ranking-subtitle',
          title: row.subtitle,
        }, row.subtitle)),
    ...entry.columns.map((column) => {
      const value = row.values[column.key];
      const tone = toneOf(value, column);
      return createElement('span', {
        key: column.key,
        className: `dsh-invest-home-ranking-metric ${tone === 'flat' ? '' : `is-${tone}`}`,
        'data-tier': column.tier ?? 'primary',
        'data-col': column.key,
      }, formatRankingValue(value, column, locale));
    }),
  ];
  const className = 'dsh-invest-home-ranking-row';
  if (row.instrument === undefined) {
    return createElement('li', { className, 'data-static': 'true' }, body);
  }
  return createElement('li', null,
    createElement('button', {
      type: 'button',
      className,
      onClick: () => { openInstrument(row.instrument!.target ?? row.instrument!.id, row.instrument!.template, row.instrument!.name); },
      'aria-label': row.name,
    }, body));
}

/** 通用列表。 */
function DefaultRows(props: {
  readonly rows: readonly RankingRow[];
  readonly revealed: number;
  readonly entry: RankingEntry;
  readonly locale?: string;
  readonly t: (key: DictKey, params?: Record<string, string | number>) => string;
  readonly openInstrument: (target: string | HomeOpenTarget, template?: string, name?: string) => void;
}): ReactElement {
  const { rows, revealed, entry, locale, t, openInstrument } = props;
  const visible = rows.slice(0, Math.min(revealed, rows.length));
  return createElement('div', { className: 'dsh-invest-home-ranking-table' },
    createElement('div', { className: 'dsh-invest-home-ranking-head', 'aria-hidden': 'true' },
      createElement('span', { className: 'dsh-invest-home-ranking-rank' }, '#'),
      createElement('span', { className: 'dsh-invest-home-ranking-identity' }, t('ranking.name')),
      ...entry.columns.map((column) => createElement('span', {
        key: column.key,
        className: 'dsh-invest-home-ranking-metric',
        'data-tier': column.tier ?? 'primary',
      }, localizedText(locale, column.label)))),
    createElement('ol', { className: 'dsh-invest-home-ranking-list' },
      visible.map((row, index) => createElement(Row, {
        key: row.key,
        row,
        index,
        entry,
        ...(locale === undefined ? {} : { locale }),
        openInstrument,
      }))));
}

/** 一条榜的面板。 */
export function RankingPanel(props: RankingPanelHostProps): ReactElement {
  const { entry, component, pageActive, categoryActive, view, cache, locale, data, openInstrument } = props;
  const t = (key: DictKey, params?: Record<string, string | number>): string => {
    const template = dictOf(locale)[key];
    return params === undefined ? template : interp(template, params);
  };
  const step = entry.revealSize ?? 20;
  const feed = useRankingFeed({
    ...(data === undefined ? {} : { data }),
    entry,
    active: pageActive && categoryActive,
    ...(view === undefined ? {} : { view }),
    ...(cache === undefined ? {} : { cache }),
    ...(locale === undefined ? {} : { locale }),
  });
  const [revealed, setRevealed] = useState(step);
  const sentinel = useRef<HTMLDivElement | null>(null);

  useEffect(() => { setRevealed(step); }, [entry.id, step]);

  useEffect(() => {
    if (revealed >= feed.rows.length) return undefined;
    const node = sentinel.current;
    if (node === null || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((one) => one.isIntersecting)) {
        setRevealed((current) => Math.min(current + step, feed.rows.length));
      }
    }, { rootMargin: '0px 0px 200px 0px' });
    observer.observe(node);
    return () => { observer.disconnect(); };
  }, [revealed, feed.rows.length, step]);

  const loadMore = (): void => {
    setRevealed((current) => Math.min(current + step, feed.rows.length));
  };

  const footer = (): ReactElement | null => {
    const parts: ReactElement[] = [];
    if (feed.state.status === 'ready' && feed.state.cached === true) {
      parts.push(createElement('span', { key: 'cached', className: 'dsh-invest-home-ranking-status' },
        t('ranking.cachedAt', { time: clockOf(feed.state.asOf) })));
    } else if (feed.state.status === 'ready') {
      parts.push(createElement('span', { key: 'updated', className: 'dsh-invest-home-ranking-status' },
        t('ranking.updatedAt', { time: clockOf(feed.state.asOf) })));
    }
    if (feed.state.status === 'ready' && feed.state.stale === true) {
      parts.push(createElement('span', {
        key: 'stale',
        className: 'dsh-invest-home-ranking-status is-warn',
      }, t('ranking.stale')));
    }
    /*
     * 表里还有旧行时才在页脚报失败：没有行的时候正文已经画出完整说明与重试，
     * 两处同屏会出现两个 Retry，用户不知道该点哪一个。
     */
    if (feed.rows.length > 0 && (feed.state.status === 'error' || feed.state.status === 'unavailable')) {
      parts.push(createElement('span', {
        key: 'failed',
        className: 'dsh-invest-home-ranking-status is-warn',
      }, feed.state.status === 'unavailable' ? t('ranking.unavailable') : t('ranking.updateFailed')));
      parts.push(createElement('button', {
        key: 'retry',
        type: 'button',
        className: 'dsh-invest-home-ranking-retry',
        onClick: feed.retry,
      }, t('card.retry')));
    }
    if (feed.rows.length > 0 && revealed >= feed.rows.length) {
      parts.push(createElement('span', {
        key: 'done',
        className: 'dsh-invest-home-ranking-status',
      }, t('ranking.allLoaded', { count: feed.rows.length })));
    }
    return parts.length === 0
      ? null
      : createElement('div', { className: 'dsh-invest-home-ranking-foot', role: 'status' }, parts);
  };

  const stateBlock = (): ReactElement | null => {
    if (feed.state.status === 'loading' && feed.rows.length === 0) {
      return createElement('div', {
        className: 'dsh-invest-home-ranking-skeleton',
        role: 'status',
        'aria-label': t('ranking.loading'),
      },
      /*
       * 骨架条在浅色主题里几乎与背景同色。只靠 aria-label 的话,用户看到的
       * 是一块空白;给一行可见的文字,「在加载」与「坏了」才分得开。
       */
      createElement('div', { className: 'dsh-invest-home-ranking-loading' }, t('ranking.loading')),
      [0, 1, 2, 3, 4, 5].map((index) => createElement('div', {
        key: index,
        className: 'dsh-invest-home-ranking-skel-row',
      },
      createElement('span', { className: 'dsh-invest-home-ranking-skel is-rank' }),
      createElement('span', { className: 'dsh-invest-home-ranking-skel is-name' }),
      createElement('span', { className: 'dsh-invest-home-ranking-skel is-metric' }))));
    }
    if (feed.rows.length === 0 && feed.state.status === 'empty') {
      return createElement('div', { className: 'dsh-invest-home-ranking-state' }, t('ranking.noData'));
    }
    if (feed.rows.length === 0 && (feed.state.status === 'error' || feed.state.status === 'unavailable')) {
      return createElement('div', { className: 'dsh-invest-home-ranking-state', role: 'alert' },
        createElement('span', null, feed.state.status === 'unavailable'
          ? t('ranking.unavailable')
          : feed.state.message),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-ranking-retry',
          onClick: feed.retry,
        }, t('card.retry')));
    }
    return null;
  };

  const renderDefault = (): ReactElement => {
    const state = stateBlock();
    return createElement('div', { className: 'dsh-invest-home-ranking-panel-body' },
      createElement(DefaultRows, {
        rows: feed.rows,
        revealed,
        entry,
        ...(locale === undefined ? {} : { locale }),
        t,
        openInstrument,
      }),
      state,
      feed.rows.length > 0 && revealed < feed.rows.length
        ? createElement('div', { ref: sentinel, className: 'dsh-invest-home-ranking-sentinel' })
        : null,
      footer());
  };

  const panelProps: RankingPanelProps = {
    spec: entry,
    active: pageActive && categoryActive,
    ...(locale === undefined ? {} : { locale }),
    data: feed.state,
    rows: feed.rows,
    revealed,
    loadMore,
    retry: feed.retry,
    openInstrument,
    renderDefault,
  };

  return createElement(SurfaceBoundary, {
    label: t('ranking.panelError'),
  }, createElement(component, panelProps));
}
