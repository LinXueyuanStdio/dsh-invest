/**
 * 行右键菜单(也用于键盘 ContextMenu / Shift+F10)。
 *
 * 刻意 portal 到 `document.body`:面板根是 `container-type` 容器,而
 * `container-type` 元素会成为其 `position: fixed` 后代的包含块 —— 不 portal 的话
 * 菜单虽然写着 `position: fixed`,坐标却是相对面板的:鼠标坐标(`clientX/Y`)和
 * 行 rect 都是视口坐标,两者一混,菜单就落在离指针很远的地方,视口夹取也量错了边。
 * 挂到 body 之后 fixed 才真的是视口坐标。
 *
 * @module dsh-invest-watchlist/client/components/context-menu
 */

import { createElement, useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Copy, FolderInput, Pin, PinOff, Trash2, type LucideIcon } from 'lucide-react';
import type { RowAction, RowActionIcon } from '../actions.ts';

/**
 * 语义图标名 → 组件。
 *
 * 注入动作(第三方插件注册的行动作)没有表项:不认识的 id 猜一个图标,比没有图标
 * 更让人误解。它们只画文字。
 */
const ACTION_ICONS: Readonly<Record<RowActionIcon, LucideIcon>> = {
  remove: Trash2,
  pin: Pin,
  unpin: PinOff,
  move: FolderInput,
  copy: Copy,
};

/** 菜单 props。 */
export interface ContextMenuProps {
  readonly x: number;
  readonly y: number;
  readonly items: readonly RowAction[];
  readonly onClose: () => void;
  readonly label: string;
  /**
   * 紧凑密度。
   *
   * 菜单 portal 到 body,已不在面板根之下 —— 继承不到根的 12px/13px,只能显式带上
   * 密度,否则它按宿主 body 的字号画,与旁边的面板不一致。
   */
  readonly compact?: boolean;
}

/** 菜单与视口边缘留的空隙。 */
const VIEWPORT_MARGIN = 8;

/**
 * 菜单。
 * @param props - 位置、动作与关闭回调。
 * @returns 菜单节点。
 */
export function ContextMenu(props: ContextMenuProps): ReactElement {
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    /*
     * 点在菜单**内部**不关闭:pointerdown 是捕获阶段、且早于 click,如果这里
     * 直接 onClose,菜单会在 click 到达菜单项之前被卸载 —— 真实浏览器里表现是
     * 「点菜单项没有任何反应」。单测只派发 click 时看不出来。
     */
    const onPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      props.onClose();
    };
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

  /*
   * 视口夹取:菜单是 fixed 定位(portal 到 body 之后才是真的视口坐标),坐标来自
   * 鼠标或选中行的 rect,右下角的行会把菜单推出屏幕。先量再改 left/top —— 用
   * style 直接写,不需要为一次布局再渲染一遍。用 layout effect 是为了不在夹取前
   * 闪一帧在屏幕外。尺寸为 0(jsdom、或还没排版)时跳过,免得把坐标改成 8。
   */
  useLayoutEffect(() => {
    const node = menuRef.current;
    if (node === null) return;
    const viewportWidth = globalThis.innerWidth;
    const viewportHeight = globalThis.innerHeight;
    if (typeof viewportWidth !== 'number' || typeof viewportHeight !== 'number'
      || viewportWidth <= 0 || viewportHeight <= 0) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    let left = props.x;
    let top = props.y;
    if (rect.width > 0 && left + rect.width > viewportWidth - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, viewportWidth - rect.width - VIEWPORT_MARGIN);
    }
    if (rect.height > 0 && top + rect.height > viewportHeight - VIEWPORT_MARGIN) {
      // 放不下就翻到锚点上方;上方也放不下就贴住底边。
      top = props.y - rect.height - 4;
      if (top < VIEWPORT_MARGIN) top = Math.max(VIEWPORT_MARGIN, viewportHeight - rect.height - VIEWPORT_MARGIN);
    }
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }, [props.x, props.y, props.items.length]);

  /*
   * 打开即聚焦第一项:右键之后键盘用户直接按 ↑/↓ 就能动,不用先 Tab。
   * 用 tabIndex=-1 让菜单项可被脚本聚焦但不进入页面 Tab 序列 —— Tab 是「离开菜单」,
   * 不该在菜单项之间绕圈。
   */
  useLayoutEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);

  /** ↑/↓/Home/End 在菜单项之间移动焦点(原生按钮负责 Enter/Space 触发)。 */
  const onMenuKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp'
      && event.key !== 'Home' && event.key !== 'End') return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : event.key === 'ArrowUp'
          ? (current <= 0 ? items.length - 1 : current - 1)
          : (current + 1) % items.length;
    items[next]?.focus();
  };

  const item = (action: RowAction, level: number): ReactElement => createElement('button', {
    key: action.id,
    type: 'button',
    role: 'menuitem',
    className: 'dsh-invest-watchlist-menu-item',
    'data-level': level,
    tabIndex: -1,
    style: level > 0 ? { paddingLeft: `${8 + level * 12}px`, opacity: 0.9 } : undefined,
    onClick: () => {
      void action.run();
      props.onClose();
    },
  },
  action.icon === undefined ? null : createElement(ACTION_ICONS[action.icon], {
    className: 'dsh-invest-watchlist-menu-icon',
    size: 14,
    strokeWidth: 1.75,
    'aria-hidden': 'true',
  }),
  createElement('span', { className: 'dsh-invest-watchlist-menu-label' }, action.label));

  const menu = createElement('div', {
    ref: menuRef,
    className: `dsh-invest-watchlist-menu${props.compact === true ? ' is-compact' : ''}`,
    role: 'menu',
    'aria-label': props.label,
    style: { left: `${props.x}px`, top: `${props.y}px` },
    onKeyDown: onMenuKeyDown,
  }, ...props.items.flatMap((action) => [
    item(action, 0),
    ...(action.children ?? []).map((child) => item(child, 1)),
  ]));
  return createPortal(menu, globalThis.document.body);
}
