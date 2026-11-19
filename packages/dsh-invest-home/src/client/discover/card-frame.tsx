/**
 * 卡片外框:标题、状态点、拖拽把手与「整卡点击」。
 *
 * 卡片组件只画 body(见 `HomeCardProps`);外框负责所有交互与可达性,这样每张卡
 * 打开详情的入口、状态点与键盘行为只有一份实现。
 *
 * 两个细节是刻意的:
 *
 *  · 标题是**按钮**(可打开时),不是标题里再塞按钮 —— 嵌套按钮在 HTML 里非法,
 *    读屏器也会把它读成两个控件;不可打开时退回 `<h3>`。
 *  · 整卡点击靠事件冒泡,但内部的可交互元素一律不触发打开:既包括原生控件
 *    (`button` / `a` / `input` / `select` / `textarea`)与 `role="button"`,也包括
 *    显式的 `[data-card-interactive]`。卡片作者给「看起来不是控件、但有自己动作」
 *    的元素(例如可点的行、标签)加上这个属性即可;否则点一下行内动作会同时打开
 *    详情。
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
import type { HomeCardView } from '../../shared/cards.ts';
import type { HTMLMotionProps } from 'motion/react';
import { motion } from 'dsh-invest/client';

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
}

/** 卡片标题:按语言取双语名,缺语言时用中文名/ id。 */
function titleOf(card: HomeCardView, locale: string | undefined): string {
  const zh = card.name?.zh ?? card.id;
  const en = card.name?.en ?? zh;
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

/**
 * 卡片外框。
 * @param props - 卡片视图、打开回调与 body。
 * @returns 一张可点击、可拖动的卡片。
 */
export function CardFrame(props: CardFrameProps): ReactElement {
  const { card, openable, onOpen, onDragStart, onHandleActivate, children, locale } = props;
  const titleId = useId();
  const title = titleOf(card, locale);
  const available = card.available;

  const onCardClick = (event: ReactMouseEvent<HTMLElement>): void => {
    if (!openable) return;
    const target = event.target;
    if (target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null) return;
    onOpen();
  };

  return createElement('article', {
    className: 'dsh-invest-home-card',
    role: 'group',
    'aria-labelledby': titleId,
    'data-card-id': card.id,
    'data-available': available ? 'true' : 'false',
    onClick: onCardClick,
  },
  createElement('header', { className: 'dsh-invest-home-card-head' },
    openable
      ? createElement(motion.button, {
        id: titleId,
        type: 'button',
        className: 'dsh-invest-home-card-title',
        'data-card-interactive': 'true',
        layoutId: `card-${card.id}-title`,
        onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          onOpen();
        },
      } as unknown as HTMLMotionProps<'button'>, title)
      : createElement(motion.h3, { id: titleId, className: 'dsh-invest-home-card-title', layoutId: `card-${card.id}-title` }, title),
    createElement('span', {
      className: 'dsh-invest-home-card-dot',
      'data-status': available ? 'available' : 'unavailable',
      role: 'img',
      'aria-label': statusLabelOf(available, locale),
      style: {
        width: 6,
        height: 6,
        borderRadius: '50%',
        display: 'inline-block',
        flex: 'none',
        background: available ? 'var(--home-down, #0ecb81)' : 'var(--home-muted, #8a8f98)',
      },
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
      style: {
        padding: 0,
        border: 'none',
        background: 'transparent',
        color: 'var(--home-muted, #8a8f98)',
        cursor: 'grab',
        touchAction: 'none',
        fontSize: 12,
        lineHeight: 1,
      },
    }, '⠿')),
  createElement('div', { className: 'dsh-invest-home-card-body' }, children));
}
