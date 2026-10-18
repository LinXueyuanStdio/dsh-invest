/**
 * 行右键菜单(也用于键盘 ContextMenu / Shift+F10)。
 *
 * 刻意 portal 到 `document.body`:面板根是 `container-type` 容器,而
 * `container-type` 元素会成为其 `position: fixed` 后代的包含块 —— 不 portal 的话
 * 菜单会在面板里裁切/错位。
 *
 * @module dsh-invest-watchlist/client/components/context-menu
 */

import { createElement, useEffect, type ReactElement } from 'react';
import type { RowAction } from '../actions.ts';

/** 菜单 props。 */
export interface ContextMenuProps {
  readonly x: number;
  readonly y: number;
  readonly items: readonly RowAction[];
  readonly onClose: () => void;
  readonly label: string;
}

/**
 * 菜单。
 * @param props - 位置、动作与关闭回调。
 * @returns 菜单节点。
 */
export function ContextMenu(props: ContextMenuProps): ReactElement {
  useEffect(() => {
    const onPointer = (): void => props.onClose();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    // 捕获阶段:点菜单项自己的 click 仍然会触发 run(它先于冒泡到这里)。
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [props]);

  const item = (action: RowAction, level: number): ReactElement => createElement('button', {
    key: action.id,
    type: 'button',
    role: 'menuitem',
    className: 'dsh-invest-watchlist-menu-item',
    'data-level': level,
    style: level > 0 ? { paddingLeft: `${8 + level * 12}px`, opacity: 0.9 } : undefined,
    onClick: () => {
      void action.run();
      props.onClose();
    },
  }, action.label);

  return createElement('div', {
    className: 'dsh-invest-watchlist-menu',
    role: 'menu',
    'aria-label': props.label,
    style: { left: `${props.x}px`, top: `${props.y}px` },
  }, ...props.items.flatMap((action) => [
    item(action, 0),
    ...(action.children ?? []).map((child) => item(child, 1)),
  ]));
}
