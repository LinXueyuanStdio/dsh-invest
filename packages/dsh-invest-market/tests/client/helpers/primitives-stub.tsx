/**
 * **`@deepseek-ai/dsh-client-ui-primitives` 的替身 —— 只为 jsdom。**
 *
 * 真身没有声明运行期 dependencies，入口却静态 import 了 clsx / shiki，pnpm 的
 * isolated linker 下 vitest 在收集阶段就会红。
 *
 * @module dsh-invest-market/tests/client/helpers/primitives-stub
 */

import { createElement, type ReactNode } from 'react';

/** 菜单替身：受控展开 + `role=menuitem`。 */
export function Menu({ open, items, selectedId, onSelect, anchor }: {
  readonly open: boolean;
  readonly items: readonly { readonly id: string; readonly label?: ReactNode; readonly type?: string; readonly text?: string; readonly disabled?: boolean }[];
  readonly selectedId?: string;
  readonly onSelect: (id: string) => void;
  readonly onClose: () => void;
  readonly anchor?: ReactNode;
  readonly align?: 'start' | 'end';
  readonly portal?: boolean;
  readonly selection?: 'fill' | 'none';
}): ReactNode {
  return createElement('div', null,
    anchor,
    open
      ? createElement('div', { role: 'menu' },
        items.map((item) => item.type ? createElement('span', { key: item.id }, item.text) : createElement('button', {
          disabled: item.disabled,
          key: item.id,
          type: 'button',
          role: 'menuitem',
          'aria-checked': item.id === selectedId,
          onClick: () => onSelect(item.id),
        }, item.label)))
      : null);
}

export { Button, Input, Modal, Switch } from '../../../../dsh-invest/tests/client/helpers/primitives-stub.tsx';
