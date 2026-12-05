/**
 * **`@deepseek-ai/dsh-client-ui-primitives` 的替身 —— 只为 jsdom。**
 *
 * 发布出来的原语包入口静态 import 了 `clsx` / `shiki` / `simple-icons` 等一大票
 * 由宿主打包保证的东西；pnpm 的 isolated linker 下一个都解析不到，直接 value
 * import 真身会让 vitest 在收集阶段红（`Cannot find package 'clsx'`）。生产走宿主
 * 模块表，产物里对这个包只留一行 `require`，所以替身不进产物。
 *
 * 只导出本包产品代码真的 value-import 的成员（`Modal` / `Button`），形状照真身写；
 * 加新原语时再补，不要预先铺开整个导出面。
 *
 * @module dsh-invest-asset/tests/client/helpers/primitives-stub
 */

import { createElement, forwardRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 宿主 `Button` 的最小替身：variant/size 落成 data 属性，原生属性透传。 */
export const Button = forwardRef<HTMLButtonElement, {
  readonly variant?: 'primary' | 'ghost' | 'outline' | 'toolbar';
  readonly size?: 'md' | 'sm';
  readonly icon?: ReactNode;
} & Record<string, unknown>>(function Button({ variant = 'ghost', size = 'md', icon, children, ...rest }, ref) {
  return createElement('button', {
    ...rest,
    ref,
    type: (rest['type'] as string | undefined) ?? 'button',
    'data-variant': variant,
    'data-size': size,
  }, (icon === undefined ? children : createElement('span', null, icon as ReactNode, children as ReactNode)) as ReactNode);
});

/**
 * 宿主 `Modal` 的最小替身：portal 到 body，`role="dialog"` 带标题。
 *
 * 真身的焦点圈禁、层栈与遮罩动画属于上游；这里保留「弹窗不在页面容器里、
 * 测试能从 body 上读到它」这一条契约。
 */
export function Modal({ open, onClose, title, closeLabel, description, children, footer }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly closeLabel?: string;
  readonly description?: string;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}) {
  if (!open) return null;
  return createPortal(
    createElement('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      createElement('header', null,
        createElement('h2', null, title),
        closeLabel === undefined ? null : createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×')),
      description === undefined ? null : createElement('p', null, description),
      createElement('div', null, children),
      footer === undefined ? null : createElement('footer', null, footer)),
    document.body,
  );
}
