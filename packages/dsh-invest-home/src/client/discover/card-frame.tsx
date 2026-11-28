/**
 * 卡片外框:标题、状态点、缓存/实时状态、拖拽把手与「整卡点击」。
 *
 * 卡片组件只画 body(见 `HomeCardProps`);外框负责所有交互与可达性,这样每张卡
 * 打开详情的入口、状态点与键盘行为只有一份实现。
 *
 * 三个细节是刻意的:
 *
 *  · 标题是**按钮**(可打开时),不是标题里再塞按钮 —— 嵌套按钮在 HTML 里非法,
 *    读屏器也会把它读成两个控件;不可打开时退回 `<h3>`。
 *  · 整卡点击靠事件冒泡,但内部的可交互元素一律不触发打开:既包括原生控件
 *    (`button` / `a` / `input` / `select` / `textarea`)与 `role="button"`,也包括
 *    显式的 `[data-card-interactive]`。卡片作者给「看起来不是控件、但有自己动作」
 *    的元素(例如可点的行、标签)加上这个属性即可;否则点一下行内动作会同时打开
 *    详情。
 *  · **加载中也要把 body 挂上。** 数据在 300ms 防抖 + WS 往返之后才到,但卡片组件
 *    (以及它的错误态、标记属性)不能因此消失;「先有卡片、再等数据」比「数据到了
 *    才长出卡片」稳定,详情栈与 e2e 都依赖这一点。状态由头部章说明,body 自己画
 *    它的加载态。
 *
 * @module dsh-invest-home/client/discover/card-frame
 */

import {
  createElement,
  useId,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { HomeCardData, HomeCardView } from '../../shared/cards.ts';
import type { HTMLMotionProps } from 'motion/react';
import { motion } from 'dsh-invest/client';
import { GripVertical } from 'lucide-react';
import { DICT_EN } from '../i18nEn.ts';
import { interpolate } from '../i18n.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

/**
 * 卡片 body 里这些元素自己处理点击,整卡打开必须让路。
 *
 * `[data-card-interactive]` 是给非原生控件(自定义行/标签)的显式标记;它写进
 * 卡片组件的契约里(`HomeCardProps` 的 body 约定),不靠类名猜。
 */
const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[data-card-interactive]',
].join(', ');

/** 卡片外框 props。 */
export interface CardFrameProps {
  /** 布局视图(标题/可用性/跨度)。 */
  readonly card: HomeCardView;
  /** 这张卡有没有可打开的详情;为假时标题不是按钮,整卡点击也不响应。 */
  readonly openable: boolean;
  onOpen(): void;
  /** 把手按下;拖拽实现由容器注入(Task 16)。 */
  onDragStart?(event: ReactPointerEvent<HTMLElement>): void;
  /** 把手的键盘激活:回车/空格打开「自定义首页」(拖拽不要求键盘等价物)。 */
  onHandleActivate?(): void;
  /** 卡片 body(经 createElement 的 children 参数传入,所以可选)。 */
  readonly children?: ReactNode;
  /** 标题语言;缺省中文(外框拿不到翻译函数,语言由容器给)。 */
  readonly locale?: string;
  /** 数据五态;缺席时按「没有数据面」画(旧宿主/测试)。 */
  readonly data?: HomeCardData;
}

/** 卡片标题:按语言取双语名,缺语言时用中文名/ id。 */
function titleOf(card: HomeCardView, locale: string | undefined): string {
  const zh = card.name?.zh ?? card.id;
  const en = card.name?.en ?? zh;
  return locale === 'en' ? en : zh;
}

/** 卡片描述:标题下面那行短说明;缺英文时退回中文。 */
function descriptionOf(card: HomeCardView, locale: string | undefined): string {
  const zh = card.description?.zh ?? '';
  const en = card.description?.en ?? zh;
  return locale === 'en' ? en : zh;
}

/** 状态点的可读说明(视觉上是圆点,读屏器读这句)。 */
function statusLabelOf(available: boolean, locale: string | undefined): string {
  if (locale === 'en') return available ? 'Available' : 'Unavailable';
  return available ? '可用' : '不可用';
}

/** 把手的可访问名字。 */
function handleLabelOf(title: string, locale: string | undefined): string {
  return locale === 'en' ? `Drag ${title}` : `拖动 ${title}`;
}

/** 按语言取字典。与容器同一套判据(只认 `en`)。 */
function dictionaryFor(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale === 'en' ? DICT_EN : DICT_ZH;
}

/** `HH:MM`;非法时间给空串(宁可没有,也不画一个假时间)。 */
function clockOf(asOf: number): string {
  if (!Number.isFinite(asOf)) return '';
  const date = new Date(asOf);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 头部的小状态章。 */
interface StateChip {
  readonly label: string;
  readonly title: string;
  readonly tone: 'live' | 'cached' | 'loading' | 'error' | 'empty';
}

/**
 * 把数据五态折成头部状态章。
 *
 * `static` 是「这张卡没有 dataset」(数据中心),不画章:它没有「现在新不新」这件事。
 * @param data - 数据五态。
 * @param t - 文案函数。
 * @returns 状态章;静态卡为 undefined。
 */
function chipOf(data: HomeCardData | undefined, t: (key: DictKey) => string): StateChip | undefined {
  if (data === undefined || data.status === 'static') return undefined;
  if (data.status === 'loading') {
    return { label: t('card.loading'), title: t('card.loading'), tone: 'loading' };
  }
  if (data.status === 'error') {
    return { label: t('card.offline'), title: data.message, tone: 'error' };
  }
  if (data.status === 'empty') {
    return { label: t('card.empty'), title: t('card.empty'), tone: 'empty' };
  }
  const time = clockOf(data.asOf);
  if (data.cached === true) {
    return {
      label: t('card.cached'),
      title: time === '' ? t('card.cached') : interpolate(t('card.cachedHint'), { time }),
      tone: 'cached',
    };
  }
  if (data.stale === true) {
    return { label: t('card.staleShort'), title: t('card.stale'), tone: 'cached' };
  }
  return { label: t('card.live'), title: t('card.live'), tone: 'live' };
}

/**
 * 卡片外框。
 * @param props - 卡片视图、打开回调与 body。
 * @returns 一张可点击、可拖动的卡片。
 */
export function CardFrame(props: CardFrameProps): ReactElement {
  const { card, openable, onOpen, onDragStart, onHandleActivate, children, locale, data } = props;
  const titleId = useId();
  const title = titleOf(card, locale);
  const description = descriptionOf(card, locale);
  const available = card.available;
  const t = (key: DictKey): string => dictionaryFor(locale)[key];
  const chip = chipOf(data, t);
  const loading = data?.status === 'loading';

  const onCardClick = (event: ReactMouseEvent<HTMLElement>): void => {
    if (!openable) return;
    const target = event.target;
    if (target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null) return;
    onOpen();
  };

  const titleNode = openable
    ? createElement(motion.button, {
      id: titleId,
      type: 'button',
      className: 'dsh-invest-home-card-title',
      'data-card-interactive': 'true',
      title: description === '' ? undefined : description,
      layoutId: `card-${card.id}-title`,
      onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onOpen();
      },
    } as unknown as HTMLMotionProps<'button'>, title)
    : createElement(motion.h3, {
      id: titleId,
      className: 'dsh-invest-home-card-title',
      title: description === '' ? undefined : description,
      layoutId: `card-${card.id}-title`,
    }, title);

  return createElement('article', {
    className: 'dsh-invest-home-card',
    role: 'group',
    'aria-labelledby': titleId,
    'aria-busy': loading ? 'true' : undefined,
    'data-card-id': card.id,
    'data-available': available ? 'true' : 'false',
    'data-state': data?.status ?? 'none',
    'data-cached': data?.status === 'ready' && data.cached === true ? 'true' : 'false',
    onClick: onCardClick,
  },
  createElement('header', { className: 'dsh-invest-home-card-head' },
    createElement('div', { className: 'dsh-invest-home-card-head-text' },
      titleNode),
    chip === undefined
      ? null
      : createElement('span', {
        className: 'dsh-invest-home-card-chip',
        'data-tone': chip.tone,
        title: chip.title,
        // 卡片 body 不再重复过期提示后，缓存/过期章就是读屏唯一的状态出口。
        role: chip.tone === 'cached' ? 'status' : undefined,
      },
      createElement('span', { className: 'dsh-invest-home-card-chip-dot', 'aria-hidden': 'true' }),
      createElement('span', { className: 'dsh-invest-home-card-chip-text' }, chip.label)),
    createElement('span', {
      className: 'dsh-invest-home-card-dot',
      'data-status': available ? 'available' : 'unavailable',
      role: 'img',
      'aria-label': statusLabelOf(available, locale),
    }),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-home-card-handle',
      'data-card-interactive': 'true',
      'aria-label': handleLabelOf(title, locale),
      onPointerDown: onDragStart,
      onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
        // 只接管回车/空格;方向键留给滚动,点击仍归把手自己的拖拽。
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onHandleActivate?.();
      },
    }, createElement(GripVertical, { size: 14, strokeWidth: 2, 'aria-hidden': 'true' }))),
  createElement('div', {
    className: 'dsh-invest-home-card-body',
    'data-loading': loading ? 'true' : 'false',
  }, children));
}
