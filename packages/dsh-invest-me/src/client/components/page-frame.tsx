/**
 * 二级页共用的内容块。
 *
 * 页面头用核心导出的 `PageHeader`(与首页卡详情同一份),这里只提供「整页内容列 +
 * 字段行」两个小件,不重画宿主页面栈的 header/返回键。
 *
 * @module dsh-invest-me/client/components/page-frame
 */

import { createElement, type ReactElement, type ReactNode } from 'react';

/** 二级页的内容根(撑满宿主页面栈给的宽度)。 */
export function MePageContent({ children }: { readonly children?: ReactNode }): ReactElement {
  return createElement('div', { className: 'dsh-invest-me-page-content' }, children);
}

/**
 * 一行「标签 + 值 + 可选动作」。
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
    createElement('span', { className: 'dsh-invest-me-label' }, props.label),
    createElement('span', { className: 'dsh-invest-me-value' }, props.children),
    props.action === undefined
      ? null
      : createElement('span', { className: 'dsh-invest-me-field-action' }, props.action),
  );
}
