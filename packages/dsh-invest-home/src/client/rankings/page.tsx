/**
 * 「热榜」页：二级类目 tablist + 类目内榜单 chips + 通用面板。
 *
 * 所有类目面板都挂载（非当前类目 `hidden`），非当前类目以 `warm` 预取首帧；
 * 首页 tab 不活跃时 `active=false`，所有订阅退掉。
 *
 * @module dsh-invest-home/client/rankings/page
 */

import {
  createElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { TabList } from 'dsh-invest-ui-primitives';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';
import { useSlotEntries } from '../slots.ts';
import type { SlotsLike } from '../types.ts';
import { HOME_RANKINGS_SLOT } from '../constants.ts';
import { localizedText } from './format.ts';
import { RankingPanel } from './panel.tsx';
import { readRankingCategories, type RankingCategory } from './read.ts';
import { useRankingViews } from './views.ts';
import type { RankingContribution } from './read.ts';

/** 页面 props。 */
export interface RankingPageProps {
  readonly slots?: SlotsLike;
  readonly data?: InvestDataApi;
  /** 首页「热榜」tab 是否活跃。 */
  readonly active: boolean;
  readonly locale?: string;
  readonly openInstrument: (id: string, template?: string, name?: string) => void;
}

function dictOf(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale?.toLowerCase().startsWith('en') === true ? DICT_EN : DICT_ZH;
}

function interp(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match: string, name: string) =>
    (Object.hasOwn(params, name) ? String(params[name]) : match));
}

/** 一个类目的面板（chips + 当前榜）。 */
function CategoryPanel(props: {
  readonly category: RankingCategory;
  readonly active: boolean;
  readonly pageActive: boolean;
  readonly preload: boolean;
  readonly locale?: string;
  readonly data?: InvestDataApi;
  readonly openInstrument: (id: string, template?: string, name?: string) => void;
  readonly t: (key: DictKey, params?: Record<string, string | number>) => string;
}): ReactElement {
  const { category, active, pageActive, preload, locale, data, openInstrument, t } = props;
  const [selected, setSelected] = useState<string | undefined>(category.rankings[0]?.entry.id);
  useEffect(() => {
    if (category.rankings.some((one) => one.entry.id === selected)) return;
    setSelected(category.rankings[0]?.entry.id);
  }, [category, selected]);
  const ranking = category.rankings.find((one) => one.entry.id === selected)
    ?? category.rankings[0];
  if (ranking === undefined) return createElement('div', null);
  const chips = category.rankings.length > 1
    ? createElement('div', {
      className: 'dsh-invest-home-ranking-chips',
      role: 'group',
      'aria-label': t('ranking.chips'),
    }, category.rankings.map((one: RankingContribution) => createElement('button', {
      key: one.entry.id,
      type: 'button',
      className: 'dsh-invest-home-ranking-chip',
      'aria-pressed': one.entry.id === ranking.entry.id,
      onClick: () => { setSelected(one.entry.id); },
    }, localizedText(locale, one.entry.label))))
    : null;
  return createElement('div', { className: 'dsh-invest-home-ranking-category' },
    chips,
    createElement(RankingPanel, {
      key: ranking.entry.id,
      entry: ranking.entry,
      component: ranking.component,
      pageActive,
      categoryActive: active,
      preload,
      ...(ranking.view === undefined ? {} : { view: ranking.view }),
      ...(locale === undefined ? {} : { locale }),
      ...(data === undefined ? {} : { data }),
      openInstrument,
    }));
}

/** 热榜页。 */
export function RankingPage(props: RankingPageProps): ReactElement {
  const { slots, data, active, locale, openInstrument } = props;
  const base = useId().replace(/:/g, '');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const t = (key: DictKey, params?: Record<string, string | number>): string => {
    const template = dictOf(locale)[key];
    return params === undefined ? template : interp(template, params);
  };
  const entries = useSlotEntries(slots, HOME_RANKINGS_SLOT);
  const views = useRankingViews(data);
  const categories = useMemo(() => readRankingCategories(entries, views, (message) => {
    console.warn(`[dsh-invest-home] ${message}`);
  }), [entries, views]);
  const [activeId, setActiveId] = useState<string | undefined>(categories[0]?.id);
  useEffect(() => {
    if (categories.some((one) => one.id === activeId)) return;
    setActiveId(categories[0]?.id);
  }, [categories, activeId]);
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const cats = root.querySelector<HTMLElement>('.dsh-invest-home-ranking-cats');
    const selected = cats?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (cats === undefined || cats === null || selected === null || selected === undefined) return;
    const box = cats.getBoundingClientRect();
    const tab = selected.getBoundingClientRect();
    const left = cats.scrollLeft + (tab.left - box.left) - (box.width - tab.width) / 2;
    if (typeof cats.scrollTo === 'function') cats.scrollTo({ left, behavior: 'smooth' });
    else cats.scrollLeft = left;
  }, [activeId]);
  if (categories.length === 0) {
    return createElement('div', { className: 'dsh-invest-home-ranking', 'data-testid': 'ranking-page' },
      createElement('div', { className: 'dsh-invest-home-ranking-empty', role: 'status' },
        t('ranking.empty')));
  }
  const current = categories.find((one) => one.id === activeId) ?? categories[0]!;
  const currentIndex = categories.indexOf(current);
  const neighbors = new Set([
    categories[currentIndex - 1]?.id,
    categories[currentIndex + 1]?.id,
  ].filter((id): id is string => id !== undefined));
  const select = (id: string): void => {
    setActiveId(id);
    const root = rootRef.current?.closest('.dsh-invest-home-root');
    if (root instanceof HTMLElement) root.scrollTop = 0;
  };
  const idOf = (index: number): string => `${base}-cat-${index}`;
  const panelIdOf = (index: number): string => `${base}-panel-${index}`;
  return createElement('div', {
    ref: rootRef,
    className: 'dsh-invest-home-ranking',
    'data-testid': 'ranking-page',
  },
  categories.length > 1
    ? createElement(TabList, {
      items: categories.map((one) => ({ value: one.id, label: localizedText(locale, one.label) })),
      value: current.id,
      onValueChange: select,
      label: t('ranking.categories'),
      idOf: (_value: string, index: number) => idOf(index),
      panelIdOf: (_value: string, index: number) => panelIdOf(index),
      className: 'dsh-invest-home-ranking-cats',
      itemClassName: 'dsh-invest-home-ranking-cat',
    })
    : null,
  categories.map((category, index) => {
    const isActive = category.id === current.id;
    return createElement('div', {
      key: category.id,
      id: panelIdOf(index),
      role: 'tabpanel',
      ...(categories.length > 1 ? { 'aria-labelledby': idOf(index) } : {}),
      className: 'dsh-invest-home-ranking-catpanel',
      hidden: !isActive,
    }, createElement(CategoryPanel, {
      category,
      active: isActive,
      pageActive: active,
      preload: !isActive && neighbors.has(category.id),
      ...(locale === undefined ? {} : { locale }),
      ...(data === undefined ? {} : { data }),
      openInstrument,
      t,
    }));
  }));
}
