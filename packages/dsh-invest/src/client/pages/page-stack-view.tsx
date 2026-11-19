/**
 * 页面栈的整页层（D-18 的 A2）。
 *
 * 栈非空且当前席位活跃时，它以 `position:absolute; inset:0` 盖住整个
 * workbench（`ShellBody` 的根），nav 让位；header 由 host 统一画（back +
 * 标题 + 可选 actions），插件只画 body。焦点/滚动/Esc 也归这里。
 *
 * 不用 `fixed`：工作台有 `container-type`（AGENTS「样式」），fixed 的包含块
 * 会被改成容器，页面会被裁成面板。共享元素的 `layoutId` 在 Task 5 接。
 *
 * @module dsh-invest/client/pages/page-stack-view
 */

import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import type { PageSeat } from '../../shared/pages.ts';
import type { LocaleId } from '../../shared/locale.ts';
import type { PageEnv, InvestPagesApi } from '../invest/pages.ts';
import type { HTMLMotionProps } from 'motion/react';
import { AnimatePresence, motion, useReducedMotion } from './motion.ts';
import type { Translate } from '../i18n.ts';

/** 整页层的入参。 */
export interface PageStackViewProps {
  readonly pages: InvestPagesApi;
  readonly t: Translate;
  readonly seat: PageSeat;
  readonly locale?: LocaleId;
  readonly sessionId?: string;
  readonly workspace?: string;
}

const EMPTY_STACK: readonly never[] = [];

/**
 * 画栈顶页面。
 * @param props - 见 {@link PageStackViewProps}。
 * @returns 整页或 null（栈空 / 非活动席位 / 注册已撤）。
 */
export function PageStackView({ pages, t, seat, locale, sessionId, workspace }: PageStackViewProps): ReactElement | null {
  const stack = useSyncExternalStore(pages.subscribe, pages.stack);
  const activeSeat = useSyncExternalStore(pages.subscribe, pages.seat);
  const reduceMotion = useReducedMotion() === true;
  const open = stack.length > 0 && activeSeat === seat;
  const top = stack[stack.length - 1];
  const registration = top === undefined ? undefined : pages.registration(top.kind);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      pages.back();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus.current?.focus();
    };
  }, [open, pages]);

  const back = useCallback(() => { pages.back(); }, [pages]);

  if (!open || top === undefined || registration === undefined) return null;

  const env: PageEnv = {
    t,
    ...(locale === undefined ? {} : { locale }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(workspace === undefined ? {} : { workspace }),
  };
  const body = registration.component({
    params: top.params,
    back,
    t,
    ...(locale === undefined ? {} : { locale }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(workspace === undefined ? {} : { workspace }),
  });

  return createElement(
    AnimatePresence,
    { initial: false, mode: 'popLayout' },
    createElement(
      motion.section,
      {
        key: top.id,
        className: 'dsh-invest-page-stack',
        'data-dsh-invest-page-stack': '',
        role: 'region',
        'aria-labelledby': 'dsh-invest-page-stack-title',
        initial: reduceMotion ? false : { opacity: 0, x: 24 },
        animate: { opacity: 1, x: 0 },
        exit: reduceMotion ? { opacity: 0 } : { opacity: 0, x: 24 },
        transition: { duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' },
      } as unknown as HTMLMotionProps<'section'>,
      createElement(
        'header',
        { className: 'dsh-invest-page-stack-header' },
        createElement(
          'button',
          {
            type: 'button',
            className: 'dsh-invest-page-stack-back',
            'data-dsh-invest-page-stack-back': '',
            'aria-label': t('pageStack.back'),
            ref: backRef,
            onClick: back,
          },
          t('pageStack.back'),
        ),
        createElement(motion.h2, {
          id: 'dsh-invest-page-stack-title',
          className: 'dsh-invest-page-stack-title',
          ...(top.sharedId === undefined ? {} : { layoutId: top.sharedId }),
        }, top.title),
        registration.actions === undefined
          ? null
          : createElement('div', { className: 'dsh-invest-page-stack-actions' }, registration.actions(top.params, env)),
      ),
      createElement('div', { className: 'dsh-invest-page-stack-body' }, body),
    ),
  );
}
