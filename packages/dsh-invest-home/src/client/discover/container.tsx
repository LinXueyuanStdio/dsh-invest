/**
 * 发现页的 masonry 卡片容器(默认发现面)。
 *
 * 它只做四件事,**不**写任何卡片特例:
 *
 *  1. **顺序**:按布局行(`config.cards`)的顺序取目录视图(`config.catalog`),
 *     只画启用行;目录里已经没有的 id(卸载的插件)跳过 —— 行仍留在库里。
 *  2. **合并**:宿主算好的可用性(`available` / `reason`)决定是占位、真卡还是
 *     「卡片组件未加载」;客户端组件账本按卡 id 对齐。
 *  3. **卡槽**:每张卡一个 8px 网格跨度的槽(`useMasonrySpan`),布局跨度来自行
 *     (`data-span` + CSS,窄容器由容器查询压成一列)。
 *  4. **尾巴**:末尾整行「自定义首页」(Task 16 接弹窗)与全禁用空态。
 *
 * 数据面归 `useCardData`:真卡拿到五态 `HomeCardData`,占位卡与组件缺失卡一次都
 * 不订阅。没有 `config` 时退到 seed 默认布局并全部画成占位 —— 这是「布局还没到」
 * 的诚实画面,不是伪造数据。
 *
 * @module dsh-invest-home/client/discover/container
 */

import { createElement, useMemo, useRef, type ComponentType, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type {
  HomeCardProps,
  HomeCardView,
} from '../../shared/cards.ts';
import { HOME_CARD_SEED } from '../../shared/catalog.ts';
import type { HomeLayoutSnapshot } from '../../host/registry.ts';
import { CardFrame } from './card-frame.tsx';
import { interpolate } from '../i18n.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';
import { useMasonrySpan } from './masonry.ts';
import { useCardData } from './use-card-data.ts';

/** 容器 props;与 {@link import('./shell.tsx').DiscoverSurfaceProps} 兼容并多一个自定义入口。 */
export interface DiscoverContainerProps {
  /** 发现 tab 是否活跃;为假时卡片停止 demand 数据。 */
  readonly active: boolean;
  /** 浏览器数据面(只有 WS 推送)。 */
  readonly data: InvestDataApi;
  /** 布局快照;缺席时用 seed 默认布局(全部占位)。 */
  readonly config?: HomeLayoutSnapshot;
  /** 单卡组件账本,按卡 id 取;缺席时全部按「组件未加载」画。 */
  readonly components?: ReadonlyMap<string, ComponentType<HomeCardProps>>;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 卡片详情栈(Task 18);当前返回 false 时也只是不跳转。 */
  openCardDetail(cardId: string): boolean;
  /** 打开标的详情。 */
  openInstrument(instrumentId: string, template?: string): boolean;
  /** 切到一级导航页。 */
  openPage(pageId: string): boolean;
  /** 「自定义首页」;Task 16 接弹窗,缺省什么都不做。 */
  readonly onCustomize?: () => void;
}

/** 一个卡槽的 props。 */
interface CardSlotProps {
  readonly view: HomeCardView;
  readonly active: boolean;
  readonly data: InvestDataApi;
  readonly component: ComponentType<HomeCardProps> | undefined;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  readonly t: (key: DictKey) => string;
  openCardDetail(cardId: string): boolean;
  openInstrument(instrumentId: string, template?: string): boolean;
  openPage(pageId: string): boolean;
}

/** 没有组件账本时的空表(同一引用,避免无意义的重渲染)。 */
const NO_COMPONENTS: ReadonlyMap<string, ComponentType<HomeCardProps>> = new Map();

/**
 * 没有布局快照时的默认视图:10 个位置全部占位。
 *
 * 不向宿主现取目录(容器是浏览器半,没有目录读取面)也不假装插件已装 ——
 * `available: false` 会让每个槽画「待安装数据源」。
 * @returns 一份可渲染的默认快照。
 */
function buildDefaultConfig(): HomeLayoutSnapshot {
  const cards = HOME_CARD_SEED.map((seed) => ({
    id: seed.id,
    enabled: true,
    span: seed.defaultSpan,
  }));
  const catalog: HomeCardView[] = HOME_CARD_SEED.map((seed, position) => ({
    ...seed,
    available: false,
    reason: 'no-provider',
    provider: seed.provider,
    enabled: true,
    position,
    span: seed.defaultSpan,
  }));
  return {
    revision: 0,
    persisted: false,
    status: 'ready',
    cards,
    catalog,
  };
}

/** 默认布局只造一次(纯数据)。 */
const DEFAULT_CONFIG: HomeLayoutSnapshot = buildDefaultConfig();

/**
 * 把布局行 × 目录拼成按显示顺序排列的视图。
 * @param config - 布局快照;缺省用 seed 默认布局。
 * @returns 只含启用且有目录元数据的行。
 */
function joinedViews(config: HomeLayoutSnapshot | undefined): HomeCardView[] {
  const snapshot = config ?? DEFAULT_CONFIG;
  const byId = new Map(snapshot.catalog.map((view) => [view.id, view]));
  const views: HomeCardView[] = [];
  snapshot.cards.forEach((row, position) => {
    if (!row.enabled) return;
    const view = byId.get(row.id);
    // 已卸载插件的残留行:行留着(顺序/启停还在),渲染时跳过。
    if (view === undefined) return;
    views.push({ ...view, enabled: row.enabled, position, span: row.span });
  });
  return views;
}

/** 按语言取字典;缺语言时按中文(与 CardFrame 的缺省一致)。 */
function dictionaryFor(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale !== undefined && locale.toLowerCase().startsWith('en') ? DICT_EN : DICT_ZH;
}

/**
 * 一个卡槽:外框 + 真卡/占位/组件缺失 + 数据订阅。
 * @param props - 视图、数据面、组件与打开动作。
 * @returns 网格里的一个卡槽。
 */
function CardSlot(props: CardSlotProps): ReactElement {
  const {
    view, active, data, component, locale, sessionId, workspace, t,
    openCardDetail, openInstrument, openPage,
  } = props;
  const slotRef = useRef<HTMLDivElement | null>(null);

  // 占位卡与组件缺失卡不订阅:没有消费者时占一条 WS 订阅是纯浪费。只给真的要
  // 取数的卡挂观察目标,占位卡连一个 IntersectionObserver 都不建。
  const wantsData = view.available && component !== undefined && view.dataset !== undefined;
  const cardData = useCardData({
    data,
    ...(wantsData ? { dataset: view.dataset, targetRef: slotRef } : {}),
    active: active && wantsData,
    ...(locale === undefined ? {} : { locale }),
  });
  const rowSpan = useMasonrySpan(slotRef, true);

  const target = view.target;
  const openable = view.available && component !== undefined && target !== undefined;

  const open = (): void => {
    if (target === undefined) return;
    if (target.kind === 'instrument') {
      openInstrument(target.instrumentId, target.template);
      return;
    }
    if (target.kind === 'page') {
      openPage(target.pageId);
      return;
    }
    openCardDetail(view.id);
  };

  let body: ReactElement;
  if (!view.available) {
    body = createElement('div', { className: 'dsh-invest-home-card-placeholder' },
      createElement('div', { className: 'dsh-invest-home-card-placeholder-title' },
        t('card.placeholder.title')),
      createElement('div', { className: 'dsh-invest-home-card-placeholder-hint' },
        interpolate(t('card.placeholder.hint'), { provider: view.provider ?? view.id })));
  } else if (component === undefined) {
    body = createElement('div', { className: 'dsh-invest-home-card-missing' },
      createElement('div', { className: 'dsh-invest-home-card-missing-title' },
        t('card.componentMissing')),
      createElement('div', { className: 'dsh-invest-home-card-missing-hint' },
        t('card.componentMissingHint')));
  } else {
    body = createElement(component, {
      id: view.id,
      card: view,
      data: cardData,
      active,
      open,
      openInstrument: (instrumentId: string, template?: string): void => {
        openInstrument(instrumentId, template);
      },
      openPage: (pageId: string): void => { openPage(pageId); },
      ...(locale === undefined ? {} : { locale }),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(workspace === undefined ? {} : { workspace }),
    });
  }

  return createElement('div', {
    ref: slotRef,
    className: 'dsh-invest-home-masonry-item',
    'data-card-id': view.id,
    'data-span': view.span,
    'data-card-state': cardData.status,
    style: { gridRowEnd: `span ${rowSpan}` },
  }, createElement(CardFrame, {
    card: view,
    openable,
    onOpen: open,
    ...(locale === undefined ? {} : { locale }),
  }, body));
}

/**
 * 发现页卡片容器。
 * @param props - 数据面、布局、组件账本与打开动作。
 * @returns masonry 卡片网格 + 末尾自定义入口(或全禁用空态)。
 */
export function DiscoverContainer(props: DiscoverContainerProps): ReactElement {
  const { config, components, locale } = props;
  const t = (key: DictKey): string => dictionaryFor(locale)[key];
  const views = useMemo(() => joinedViews(config), [config]);
  const ledger = components ?? NO_COMPONENTS;

  return createElement('section', {
    className: 'dsh-invest-home-discover-cards',
    'data-active': props.active ? 'true' : 'false',
    'aria-label': t('cards.label'),
  },
  views.length === 0
    ? createElement('div', { className: 'dsh-invest-home-discover-empty', role: 'status' },
      createElement('div', { className: 'dsh-invest-home-discover-empty-title' }, t('cards.allHidden')),
      createElement('div', { className: 'dsh-invest-home-discover-empty-hint' }, t('cards.allHiddenHint')))
    : createElement('div', { className: 'dsh-invest-home-masonry' },
      views.map((view) => createElement(CardSlot, {
        key: view.id,
        view,
        active: props.active,
        data: props.data,
        component: ledger.get(view.id),
        ...(locale === undefined ? {} : { locale }),
        ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
        ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
        t,
        openCardDetail: props.openCardDetail,
        openInstrument: props.openInstrument,
        openPage: props.openPage,
      }))),
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-home-discover-customize',
    onClick: () => { props.onCustomize?.(); },
  }, t('cards.customize')));
}
