/**
 * 7×24 快讯卡片:时间是主轴。
 *
 * 时钟固定在左侧,标题就是原文链接(不再每行挂一个「原文」);与标题重复的摘要
 * 不画第二遍 —— 东财的 `summary` 常常只是标题的加长版。
 *
 * @module dsh-invest-home/client/hotboard/cards/hot-wire
 */

import { createElement, type ReactElement } from 'react';
import type { HomeCardProps } from '../../../shared/cards.ts';
import { CardErrorState, CardLoadingState } from '../../discover/card-state.tsx';
import { clockOf, parseWire, summaryAddsInfo, type WireRow } from '../rows.ts';
import { DICT_EN } from '../../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../../i18nZh.ts';

/** 这一页的字典。 */
function dictOf(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale !== undefined && locale.toLowerCase().startsWith('en') ? DICT_EN : DICT_ZH;
}

/** 一行快讯。 */
function WireRowItem(props: { readonly row: WireRow }): ReactElement {
  const { row } = props;
  const body = [
    createElement('time', {
      key: 'time',
      className: 'dsh-invest-home-hotwire-time',
      dateTime: row.time,
    }, clockOf(row.time)),
    createElement('span', { key: 'main', className: 'dsh-invest-home-hotwire-main' },
      createElement('span', { className: 'dsh-invest-home-hotwire-title' }, row.title),
      summaryAddsInfo(row.title, row.summary)
        ? createElement('span', { className: 'dsh-invest-home-hotwire-summary' }, row.summary)
        : null),
  ];
  return createElement('li', { className: 'dsh-invest-home-hotwire-row' },
    row.url === undefined
      ? createElement('span', { className: 'dsh-invest-home-hotwire-link is-static' }, body)
      : createElement('a', {
        className: 'dsh-invest-home-hotwire-link',
        href: row.url,
        target: '_blank',
        rel: 'noreferrer noopener',
        'data-card-interactive': 'true',
      }, body));
}

/**
 * 快讯卡片。
 * @param props - 容器给的卡片环境与数据。
 * @returns 快讯列表;解析不出行时给空态。
 */
export function HotWireCard(props: HomeCardProps): ReactElement {
  const dict = dictOf(props.locale);
  if (props.data.status === 'loading') return createElement(CardLoadingState, { locale: props.locale });
  if (props.data.status === 'error') return createElement(CardErrorState, { data: props.data, locale: props.locale });
  const rows = props.data.status === 'ready' ? parseWire(props.data.value) : [];
  if (rows.length === 0) {
    return createElement('p', { className: 'dsh-invest-home-hotrank-state' }, dict['card.empty']);
  }
  return createElement('ol', { className: 'dsh-invest-home-hotwire' },
    rows.map((row) => createElement(WireRowItem, { key: row.id, row })));
}
