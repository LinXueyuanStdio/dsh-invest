/**
 * 分组树(最多两级)。
 *
 * 计数与均值来自纯函数 `groupStats`;选中父分组时表格包含它的直接子分组,
 * 所以这里的计数与表格行数能对上(「全部」按 instrumentId 去重)。
 *
 * @module dsh-invest-watchlist/client/components/group-tree
 */

import { createElement, type ReactElement } from 'react';
import type { WatchlistGroup } from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import { GROUP_ALL, type GroupStat } from '../query.ts';

/** props。 */
export interface GroupTreeProps {
  readonly groups: readonly WatchlistGroup[];
  readonly stats: ReadonlyMap<string, GroupStat>;
  readonly activeGroup: string;
  readonly t: Translate;
  onSelect(groupId: string): void;
}

/** 一层的排序。 */
function sortLayer(groups: readonly WatchlistGroup[], parentId: string | null): WatchlistGroup[] {
  return groups
    .filter((group) => (group.parentId ?? null) === parentId)
    .sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name));
}

/**
 * 分组树。
 * @param props - 分组、统计、选中与回调。
 * @returns 导航节点。
 */
export function GroupTree(props: GroupTreeProps): ReactElement {
  const button = (group: WatchlistGroup | null, level: number): ReactElement => {
    const id = group?.id ?? GROUP_ALL;
    const stat = props.stats.get(id);
    const active = props.activeGroup === id;
    const name = group?.name ?? props.t('group.all');
    const pct = stat?.avgPct;
    return createElement('button', {
      key: id,
      type: 'button',
      className: `dsh-invest-watchlist-group${active ? ' is-active' : ''}${level > 0 ? ' is-child' : ''}`,
      'aria-pressed': active,
      'data-group-id': id,
      onClick: () => props.onSelect(id),
    },
    createElement('span', null, name),
    createElement('span', { className: 'dsh-invest-watchlist-group-meta' },
      `${props.t('group.count', { n: stat?.count ?? 0 })} · `
      + (pct === undefined ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`)));
  };

  const nodes: ReactElement[] = [button(null, 0)];
  for (const parent of sortLayer(props.groups, null)) {
    nodes.push(button(parent, 0));
    for (const child of sortLayer(props.groups, parent.id)) {
      nodes.push(button(child, 1));
    }
  }
  return createElement('nav', {
    className: 'dsh-invest-watchlist-sidebar',
    'aria-label': props.t('surface.groups'),
  }, ...nodes);
}
