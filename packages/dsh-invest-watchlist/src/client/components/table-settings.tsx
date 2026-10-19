/**
 * 表格设置弹层(列 / 外观 / 工具栏 / 分组)。
 *
 * 参考 TradingView 的 Table settings:左侧是分区,右侧是能直接看到结果的控件。
 * 列显隐与顺序写回 `view`;密度写回 host 偏好;图标/工具栏是本地呈现偏好。
 *
 * @module dsh-invest-watchlist/client/components/table-settings
 */

import { createElement, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ArrowDown, ArrowUp, Lock, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import type {
  WatchlistDocument,
  WatchlistView,
} from 'dsh-invest/client/service';
import {
  moveColumn,
  withColumnVisibility,
  type ResolvedColumn,
} from '../columns.ts';
import type { Translate } from '../i18n.ts';
import type { WatchlistPrefs, WatchlistSettingsStore } from '../settings.ts';

/** 工具栏上可显隐的控件。 */
export interface HotbarVisibility {
  readonly group: boolean;
  readonly search: boolean;
  readonly filter: boolean;
  readonly columns: boolean;
  readonly more: boolean;
}

/** 弹层 props。 */
export interface TableSettingsProps {
  readonly t: Translate;
  readonly columns: readonly ResolvedColumn[];
  readonly view: WatchlistView | undefined;
  readonly document: WatchlistDocument | undefined;
  readonly prefs: WatchlistPrefs;
  readonly settings: WatchlistSettingsStore;
  readonly showIcons: boolean;
  readonly hotbar: HotbarVisibility;
  readonly onShowIcons: (show: boolean) => void;
  readonly onHotbar: (next: HotbarVisibility) => void;
  readonly onSetView: (view: WatchlistView) => void;
  readonly onResetColumns: () => void;
  readonly onCreateGroup: (name: string) => void;
  readonly onClose: () => void;
}

type Tab = 'columns' | 'appearance' | 'hotbar' | 'watchlists';

/** 标题文本。 */
function titleOf(column: ResolvedColumn): string {
  return typeof column.contribution.title === 'function'
    ? column.contribution.title()
    : column.contribution.title;
}

/** 一张缩略预览(静态,只表达列顺序与密度)。 */
function Preview(props: { t: Translate; columns: readonly ResolvedColumn[] }): ReactElement {
  const rows = [
    { symbol: 'BTC', price: '82,548.90', vol: '$8.46b', pct: '+0.97%' },
    { symbol: 'ETH', price: '2,422.99', vol: '$6.75b', pct: '+0.29%' },
    { symbol: 'SOL', price: '105.290', vol: '$1.31b', pct: '+1.47%' },
  ];
  const visible = props.columns.filter((column) => column.visible);
  return createElement('div', { className: 'dsh-invest-watchlist-settings-preview' },
    createElement('div', { className: 'dsh-invest-watchlist-settings-preview-row is-head' },
      ...visible.map((column) => createElement('span', {
        key: column.contribution.id,
        className: `is-${column.contribution.align ?? 'left'}`,
      }, titleOf(column)))),
    ...rows.map((row) => createElement('div', {
      key: row.symbol,
      className: 'dsh-invest-watchlist-settings-preview-row',
    }, ...visible.map((column) => {
      const kind = column.contribution.id.split(':').at(-1);
      const value = kind === 'name' ? row.symbol
        : kind === 'price' ? row.price
          : kind === 'pct' ? row.pct
            : kind === 'amount' ? row.vol
              : '—';
      return createElement('span', {
        key: column.contribution.id,
        className: `is-${column.contribution.align ?? 'left'}`,
      }, value);
    }))));
}

/** 设置弹层。 */
export function TableSettings(props: TableSettingsProps): ReactElement {
  const [tab, setTab] = useState<Tab>('columns');
  const [q, setQ] = useState('');
  const [groupDraft, setGroupDraft] = useState('');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { t } = props;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [props]);

  const visible = props.columns.filter((column) => column.visible);
  const hidden = props.columns.filter((column) => !column.visible);
  const searched = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle === '') return hidden;
    return hidden.filter((column) => titleOf(column).toLowerCase().includes(needle));
  }, [hidden, q]);

  const setVisible = (column: ResolvedColumn, show: boolean): void => {
    props.onSetView(withColumnVisibility(props.view, props.columns, column.contribution.id, show));
  };
  const move = (column: ResolvedColumn, delta: -1 | 1): void => {
    props.onSetView(moveColumn(props.view, props.columns, column.contribution.id, delta));
  };
  const groups = props.document?.groups ?? [];
  const countOf = (groupId: string): number =>
    props.document?.items.filter((item) => item.groupId === groupId).length ?? 0;

  const nav = createElement('div', { className: 'dsh-invest-watchlist-settings-nav' },
    createElement('div', { className: 'dsh-invest-watchlist-settings-brand' }, t('tableSettings.title')),
    ...[
      ['columns', t('tableSettings.columns')],
      ['appearance', t('tableSettings.appearance')],
      ['hotbar', t('tableSettings.hotbar')],
      ['watchlists', t('tableSettings.watchlists')],
    ].map(([id, label]) => createElement('button', {
      key: id,
      type: 'button',
      className: `dsh-invest-watchlist-settings-tab${tab === id ? ' is-active' : ''}`,
      onClick: () => setTab(id as Tab),
    }, label)));

  const columnsPane = createElement('div', null,
    createElement('div', { className: 'dsh-invest-watchlist-settings-heading' },
      createElement('h3', null, t('tableSettings.columns')),
      createElement('span', null, t('tableSettings.columnsHint'))),
    createElement(Preview, { t, columns: props.columns }),
    createElement('div', { className: 'dsh-invest-watchlist-settings-columns' },
      createElement('section', null,
        createElement('h4', null, `${t('tableSettings.inTable')} ${visible.length}`),
        ...visible.map((column) => createElement('div', {
          key: column.contribution.id,
          className: 'dsh-invest-watchlist-settings-column',
        },
        createElement('span', { className: 'dsh-invest-watchlist-settings-grip', 'aria-hidden': 'true' }, '⠿'),
        column.contribution.id.endsWith(':name')
          ? createElement('span', {
            className: 'dsh-invest-watchlist-settings-lock',
            title: t('tableSettings.locked'),
            'aria-label': t('tableSettings.locked'),
          }, createElement(Lock, { className: 'dsh-invest-watchlist-icon', size: 13, strokeWidth: 1.8, 'aria-hidden': 'true' }))
          : createElement('input', {
            type: 'checkbox',
            checked: true,
            'aria-label': titleOf(column),
            onChange: () => setVisible(column, false),
          }),
        createElement('span', { className: 'dsh-invest-watchlist-settings-column-name' }, titleOf(column)),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-watchlist-icon-button',
          'aria-label': `${t('column.moveUp')} ${titleOf(column)}`,
          onClick: () => move(column, -1),
        }, createElement(ArrowUp, { className: 'dsh-invest-watchlist-icon', size: 14, strokeWidth: 1.8, 'aria-hidden': 'true' })),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-watchlist-icon-button',
          'aria-label': `${t('column.moveDown')} ${titleOf(column)}`,
          onClick: () => move(column, 1),
        }, createElement(ArrowDown, { className: 'dsh-invest-watchlist-icon', size: 14, strokeWidth: 1.8, 'aria-hidden': 'true' })))),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-watchlist-settings-reset',
          onClick: props.onResetColumns,
        }, t('tableSettings.resetColumns'))),
      createElement('section', null,
        createElement('h4', null, t('tableSettings.addColumns')),
        createElement('input', {
          className: 'dsh-invest-watchlist-settings-search',
          type: 'search',
          placeholder: t('tableSettings.searchColumns'),
          value: q,
          'aria-label': t('tableSettings.searchColumns'),
          onChange: (event: { target: { value: string } }) => setQ(event.target.value),
        }),
        ...(searched.length === 0
          ? [createElement('p', { key: 'none', className: 'dsh-invest-watchlist-settings-empty' }, t('tableSettings.noColumns'))]
          : searched.map((column) => createElement('div', {
            key: column.contribution.id,
            className: 'dsh-invest-watchlist-settings-column',
          },
          createElement('input', {
            type: 'checkbox',
            checked: false,
            'aria-label': titleOf(column),
            onChange: () => setVisible(column, true),
          }),
          createElement('span', { className: 'dsh-invest-watchlist-settings-column-name' }, titleOf(column))))))));

  const appearancePane = createElement('div', null,
    createElement('div', { className: 'dsh-invest-watchlist-settings-heading' },
      createElement('h3', null, t('tableSettings.appearance')),
      createElement('span', null, t('tableSettings.appearanceHint'))),
    createElement(Preview, { t, columns: props.columns }),
    createElement('section', { className: 'dsh-invest-watchlist-settings-section' },
      createElement('h4', null, t('tableSettings.rows')),
      createElement('div', { className: 'dsh-invest-watchlist-settings-field' },
        createElement('span', null, t('tableSettings.density')),
        createElement('div', { className: 'dsh-invest-watchlist-settings-segment' },
          ...[['compact', t('tableSettings.compact')], ['comfortable', t('tableSettings.comfortable')]].map(([value, label]) =>
            createElement('button', {
              key: value,
              type: 'button',
              className: value === props.prefs.density ? 'is-active' : '',
              onClick: () => props.settings.set('density', value === 'comfortable' ? 'comfortable' : 'compact'),
            }, label)))),
      createElement('div', { className: 'dsh-invest-watchlist-settings-field' },
        createElement('span', null, t('tableSettings.coinLogos')),
        createElement('div', { className: 'dsh-invest-watchlist-settings-segment' },
          ...[['show', t('tableSettings.show')], ['hide', t('tableSettings.hide')]].map(([value, label]) =>
            createElement('button', {
              key: value,
              type: 'button',
              className: (value === 'show') === props.showIcons ? 'is-active' : '',
              onClick: () => props.onShowIcons(value === 'show'),
            }, label))))));

  const hotbarPane = createElement('div', null,
    createElement('div', { className: 'dsh-invest-watchlist-settings-heading' },
      createElement('h3', null, t('tableSettings.hotbar')),
      createElement('span', null, t('tableSettings.hotbarHint'))),
    createElement('section', { className: 'dsh-invest-watchlist-settings-section' },
      createElement('h4', null, t('tableSettings.controls')),
      ...[
        ['group', t('surface.groups')],
        ['search', t('surface.search')],
        ['filter', t('filter.title')],
        ['columns', t('chrome.columns')],
        ['more', t('chrome.more')],
      ].map(([key, label]) => createElement('label', {
        key: String(key),
        className: 'dsh-invest-watchlist-settings-toggle',
      },
      createElement('span', null, label),
      createElement('input', {
        type: 'checkbox',
        checked: props.hotbar[key as keyof HotbarVisibility],
        onChange: (event: { target: { checked: boolean } }) => props.onHotbar({
          ...props.hotbar,
          [key as keyof HotbarVisibility]: event.target.checked,
        }),
      })))));

  const watchlistsPane = createElement('div', null,
    createElement('div', { className: 'dsh-invest-watchlist-settings-heading' },
      createElement('h3', null, t('tableSettings.watchlists')),
      createElement('span', null, t('tableSettings.watchlistsHint'))),
    createElement('section', { className: 'dsh-invest-watchlist-settings-section' },
      ...groups.map((group) => createElement('div', {
        key: group.id,
        className: 'dsh-invest-watchlist-settings-watchlist',
      },
      createElement('span', null, group.name),
      createElement('span', null, String(countOf(group.id))))),
      createElement('div', { className: 'dsh-invest-watchlist-settings-new-group' },
        createElement('input', {
          className: 'dsh-invest-watchlist-settings-search',
          value: groupDraft,
          placeholder: t('group.namePlaceholder'),
          'aria-label': t('group.namePlaceholder'),
          onChange: (event: { target: { value: string } }) => setGroupDraft(event.target.value),
        }),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-watchlist-button',
          onClick: () => {
            const name = groupDraft.trim();
            if (name === '') return;
            props.onCreateGroup(name);
            setGroupDraft('');
          },
        }, t('group.new')))));

  return createPortal(createElement('div', {
    className: 'dsh-invest-watchlist-menu dsh-invest-watchlist-settings-backdrop',
    onMouseDown: (event: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
      if (event.target === event.currentTarget) props.onClose();
    },
  },
  createElement('div', {
    ref: panelRef,
    className: 'dsh-invest-watchlist-settings',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': t('tableSettings.title'),
  },
  nav,
  createElement('div', { className: 'dsh-invest-watchlist-settings-body' },
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-settings-close',
      'aria-label': t('tableSettings.close'),
      onClick: props.onClose,
    }, createElement(X, { className: 'dsh-invest-watchlist-icon', size: 15, strokeWidth: 1.8, 'aria-hidden': 'true' })),
    tab === 'columns' ? columnsPane
      : tab === 'appearance' ? appearancePane
        : tab === 'hotbar' ? hotbarPane
          : watchlistsPane))), document.body);
}
