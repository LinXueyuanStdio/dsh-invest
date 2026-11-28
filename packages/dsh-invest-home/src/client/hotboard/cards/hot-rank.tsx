/**
 * 人气榜卡片:名次是主轴。
 *
 * 名次徽标固定在左侧,名称/代码占一列,涨跌幅右对齐;「为什么在榜上」的归因退到
 * 第二行。整页(点卡片或底部「查看更多」)多画名次变化与标签 —— 十行以内看的是
 * 「现在谁最热」,不是「它比昨天升了几位」。
 *
 * @module dsh-invest-home/client/hotboard/cards/hot-rank
 */

import { createElement, type ReactElement } from 'react';
import type { HomeCardProps } from '../../../shared/cards.ts';
import { CardErrorState, CardLoadingState } from '../../discover/card-state.tsx';
import { parseHot, pctOf, type HotRow } from '../rows.ts';
import { DICT_EN } from '../../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../../i18nZh.ts';

/** 这一页的字典(卡片 body 归首页,直接取本地字典,不依赖宿主语言服务)。 */
function dictOf(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale !== undefined && locale.toLowerCase().startsWith('en') ? DICT_EN : DICT_ZH;
}

/** 一行榜单。 */
function RankRow(props: { readonly row: HotRow }): ReactElement {
  const { row } = props;
  const pct = pctOf(row.changePct);
  return createElement('li', { className: 'dsh-invest-home-hotrank-row' },
    createElement('span', {
      className: 'dsh-invest-home-hotrank-rank',
      'data-tier': row.rank <= 3 ? 'top' : undefined,
      'data-first': row.rank === 1 ? 'true' : undefined,
    }, row.rank),
    createElement('span', { className: 'dsh-invest-home-hotrank-identity' },
      createElement('span', { className: 'dsh-invest-home-hotrank-name-line' },
        createElement('span', { className: 'dsh-invest-home-hotrank-name' }, row.name),
        createElement('span', { className: 'dsh-invest-home-hotrank-ticker' }, row.ticker)),
      row.reason === undefined
        ? null
        : createElement('span', { className: 'dsh-invest-home-hotrank-reason', title: row.reason }, row.reason)),
    createElement('span', { className: `dsh-invest-home-hotrank-pct is-${pct.tone}` }, pct.text));
}

/**
 * 人气榜卡片。
 * @param props - 容器给的卡片环境与数据。
 * @returns 榜单;解析不出行时给空态。
 */
export function HotRankCard(props: HomeCardProps): ReactElement {
  const dict = dictOf(props.locale);
  if (props.data.status === 'loading') return createElement(CardLoadingState, { locale: props.locale });
  if (props.data.status === 'error') return createElement(CardErrorState, { data: props.data, locale: props.locale });
  const rows = props.data.status === 'ready' ? parseHot(props.data.value) : [];
  if (rows.length === 0) {
    return createElement('p', { className: 'dsh-invest-home-hotrank-state' }, dict['card.empty']);
  }
  return createElement('div', null,
    createElement('ol', { className: 'dsh-invest-home-hotrank' },
      rows.map((row) => createElement(RankRow, { key: `${row.rank}-${row.ticker}`, row }))),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-home-hotrank-more',
      'data-card-interactive': 'true',
      onClick: (event: { stopPropagation(): void }) => {
        // 底部的「查看更多」与标题是同一个动作;别让整卡点击再触发一次。
        event.stopPropagation();
        props.open();
      },
    }, dict['hotboard.more']));
}
