/**
 * 二级页的公共页头:返回 + 标题 + 正文。
 *
 * 核心的页面栈只提供整页层与 `back`,不替页面画 header;这里把「我的」自带二级页
 * 的那份画法收在一处,免得三个页面各写一遍退栈按钮。
 *
 * @module dsh-invest-me/client/components/page-frame
 */

import { createElement, type ReactElement, type ReactNode } from 'react';
import type { Translate } from '../i18n.ts';

/** 页头 + 正文。 */
export interface MePageFrameProps {
  readonly title: string;
  readonly back: () => void;
  readonly t: Translate;
  readonly children?: ReactNode;
}

/**
 * 画一个二级页。
 * @param props - 见 {@link MePageFrameProps}。
 * @returns 整页内容。
 */
export function MePageFrame({ title, back, t, children }: MePageFrameProps): ReactElement {
  const label = t('me.back');
  return createElement(
    'div',
    { className: 'dsh-invest-me-page' },
    createElement(
      'div',
      { className: 'dsh-invest-me-page-inner' },
      createElement(
        'header',
        { className: 'dsh-invest-me-page-head' },
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-me-back',
          onClick: back,
          'aria-label': label,
          title: label,
        }, createElement('span', { 'aria-hidden': 'true' }, '←')),
        createElement('h1', { className: 'dsh-invest-me-page-title' }, title),
      ),
      createElement('div', { className: 'dsh-invest-me-page-body' }, children),
    ),
  );
}

/**
 * 一行「标签 + 值」。
 * @param props - 标签、值、可选动作。
 * @returns 字段。
 */
export function MeField(props: {
  readonly label: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}): ReactElement {
  return createElement(
    'div',
    { className: 'dsh-invest-me-field' },
    createElement(
      'div',
      { className: 'dsh-invest-me-field-head' },
      createElement('span', { className: 'dsh-invest-me-label' }, props.label),
      props.action ?? null,
    ),
    createElement('div', { className: 'dsh-invest-me-value' }, props.children),
  );
}
