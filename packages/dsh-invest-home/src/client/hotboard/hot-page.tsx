/**
 * 「同花顺热榜」整页(核心页面栈的一页)。
 *
 * 卡片里只看前 10 名;「查看更多」把它压进核心的页面栈,画完整榜单。整页比卡片多
 * 两样只在长列表里才值得画的东西:名次变化(↑/↓)与连板/人气标签;归因缺席的行
 * 退回概念标签。名次仍然是主轴,涨跌幅仍占最右一列 —— 与卡片同一套网格。
 *
 * 页面自己的 header 由本文件画(back + 标题 + 一句副标题)。
 *
 * @module dsh-invest-home/client/hotboard/hot-page
 */

import { createElement, type ReactElement } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { InvestDataApi, PageRenderProps } from 'dsh-invest/client/service';
import type { HomeCardData } from '../../shared/cards.ts';
import { useCardData } from '../discover/use-card-data.ts';
import { HOT_RANK_DATASET, parseHot, pctOf, RANK_PAGE_LIMIT, type HotRow } from './rows.ts';
import { HOT_RANK_PAGE_KIND, type HotRankPageParams } from '../../shared/hotboard.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

/** 整页榜单的页面 kind(与宿主卡片 target 对齐)。 */
export const HOT_PAGE_KIND = HOT_RANK_PAGE_KIND;

/** 页面的入口参数(见 `shared/hotboard.ts`)。 */
export type HotPageParams = HotRankPageParams;

/** 页面依赖。 */
export interface HotPageDeps {
  readonly data: InvestDataApi;
}

/** 名次变化的小标记;0 / 缺值时不占位。 */
function RankDelta(props: {
  readonly value: number | undefined;
  readonly t: (key: DictKey, params?: Record<string, string | number>) => string;
}): ReactElement | null {
  const { value, t } = props;
  if (value === undefined || value === 0) return null;
  const up = value > 0;
  const label = up
    ? t('hotboard.rank.up', { count: Math.abs(value) })
    : t('hotboard.rank.down', { count: Math.abs(value) });
  return createElement('span', {
    className: `dsh-invest-home-hotpage-delta is-${up ? 'up' : 'down'}`,
    'aria-label': label,
    title: label,
  }, up ? '↑' : '↓', Math.abs(value));
}

/** 一行完整榜单。 */
function PageRow(props: {
  readonly row: HotRow;
  readonly t: (key: DictKey, params?: Record<string, string | number>) => string;
}): ReactElement {
  const { row, t } = props;
  const pct = pctOf(row.changePct);
  const meta = row.reason
    ?? (row.concepts === undefined || row.concepts.length === 0 ? undefined : row.concepts.join(' / '));
  return createElement('li', { className: 'dsh-invest-home-hotpage-row' },
    createElement('span', {
      className: 'dsh-invest-home-hotpage-rank',
      'data-tier': row.rank <= 3 ? 'top' : undefined,
      'data-first': row.rank === 1 ? 'true' : undefined,
    },
    createElement('span', { className: 'dsh-invest-home-hotpage-rank-num' }, row.rank),
    createElement(RankDelta, { value: row.rankChange, t })),
    createElement('span', { className: 'dsh-invest-home-hotpage-identity' },
      createElement('span', { className: 'dsh-invest-home-hotpage-name-line' },
        createElement('span', { className: 'dsh-invest-home-hotpage-name' }, row.name),
        createElement('span', { className: 'dsh-invest-home-hotpage-ticker' }, row.ticker),
        row.tag === undefined
          ? null
          : createElement('span', { className: 'dsh-invest-home-hotpage-tag' }, row.tag)),
      meta === undefined
        ? null
        : createElement('span', { className: 'dsh-invest-home-hotpage-reason', title: meta }, meta)),
    createElement('span', { className: `dsh-invest-home-hotpage-pct is-${pct.tone}` }, pct.text));
}

/** 整页骨架:行高与真行一致,数据到达时列表不跳。 */
function PageSkeleton(props: { readonly label: string }): ReactElement {
  return createElement('div', {
    className: 'dsh-invest-home-hotboard-skeleton dsh-invest-home-hotpage-skeleton',
    role: 'status',
    'aria-label': props.label,
  },
  createElement('span', { className: 'dsh-invest-home-sr' }, props.label),
  [0, 1, 2, 3, 4, 5].map((key) => createElement('div', { className: 'dsh-invest-home-hotpage-skel-row', key },
    createElement('span', { className: 'dsh-invest-home-hotboard-skel is-rank' }),
    createElement('span', { className: 'dsh-invest-home-hotboard-skel is-name' }),
    createElement('span', { className: 'dsh-invest-home-hotboard-skel is-pct' }))));
}

/** 页面正文(按状态分派)。 */
function PageBody(props: {
  readonly data: HomeCardData;
  readonly t: (key: DictKey, params?: Record<string, string | number>) => string;
}): ReactElement {
  const { data, t } = props;
  if (data.status === 'loading') return createElement(PageSkeleton, { label: t('card.loading') });
  if (data.status === 'error') {
    return createElement('div', { className: 'dsh-invest-home-hotpage-state' },
      createElement('span', { title: data.message }, t('card.error', { message: data.message })),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-hotboard-retry',
        onClick: data.retry,
      }, createElement(RefreshCw, { size: 13, 'aria-hidden': true }), t('card.retry')));
  }
  const rows = data.status === 'ready' ? parseHot(data.value) : [];
  if (rows.length === 0) {
    return createElement('div', { className: 'dsh-invest-home-hotpage-state' },
      createElement('span', null, t('card.empty')));
  }
  return createElement('ol', { className: 'dsh-invest-home-hotpage-list' },
    rows.map((row) => createElement(PageRow, { key: `${row.rank}-${row.ticker}`, row, t })));
}

/**
 * 造「同花顺热榜」整页。
 * @param deps - 数据面。
 * @returns 页面组件。
 */
export function makeHotPage(deps: HotPageDeps): (props: PageRenderProps<HotPageParams>) => ReactElement {
  return function HotPage(props: PageRenderProps<HotPageParams>): ReactElement {
    const dict: Readonly<Record<DictKey, string>> = props.locale !== undefined
      && props.locale.toLowerCase().startsWith('en') ? DICT_EN : DICT_ZH;
    const t = (key: DictKey, params?: Record<string, string | number>): string => {
      const template = dict[key];
      if (params === undefined) return template;
      return template.replace(/\{(\w+)\}/g, (match: string, name: string) =>
        (Object.hasOwn(params, name) ? String(params[name]) : match));
    };
    const limit = props.params.limit ?? RANK_PAGE_LIMIT;
    const hot = useCardData({
      data: deps.data,
      dataset: { id: HOT_RANK_DATASET, params: { limit, period: 'day' } },
      active: true,
      ...(props.locale === undefined ? {} : { locale: props.locale }),
    });
    return createElement('div', { className: 'dsh-invest-home-hotpage', 'data-testid': 'hot-page' },
      createElement('header', { className: 'dsh-invest-home-hotpage-head' },
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-hotpage-back',
          onClick: props.back,
          'aria-label': t('hotboard.back'),
          title: t('hotboard.back'),
        }, createElement(ArrowLeft, { size: 16, 'aria-hidden': true })),
        createElement('div', { className: 'dsh-invest-home-hotpage-heading' },
          createElement('h2', { className: 'dsh-invest-home-hotpage-title' }, t('hotboard.page.title')),
          createElement('p', { className: 'dsh-invest-home-hotpage-sub' }, t('hotboard.page.subtitle')))),
      createElement('div', { className: 'dsh-invest-home-hotpage-body' },
        createElement(PageBody, { data: hot, t })));
  };
}
