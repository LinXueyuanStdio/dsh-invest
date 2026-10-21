/**
 * **`@deepseek-ai/dsh-client-ui-primitives` 的替身 —— 只为 jsdom。**
 *
 * 生产走**宿主模块表**:产物里对这个包只留一行 `require`,由宿主的
 * `PLATFORM_MODULES`(`client/web/src/platform.ts`)+ `seed.ts` 的静态 import 提供 ——
 * 每个 GUI 用户本来就在加载它,所以插件用它的运行期成本是一个 require。
 * 本文件**不进产物**,别名只写在 `vitest.config.ts` 的 client 项目里。
 *
 * ## 为什么必须有它
 *
 * 发布出来的 `0.2.0-rc.2` **没有声明任何 `dependencies`**(只有 peer `@deepseek-ai/cordis`),
 * 而它的入口 `lib/index.js` 静态 import 了 `clsx` / `shiki` / `simple-icons` /
 * `mdast-util-*` 等一大票东西 —— 那些在宿主的打包里由宿主自己保证,在 pnpm 的
 * isolated linker 下一个都解析不到。实测(2026-10):直接 value import 真身时
 * vitest 在**收集阶段**就红,`Cannot find package 'clsx'`,一条用例都没跑。
 * 换依赖清单去凑齐真身的整个依赖图是另一个方向的错误(那等于把宿主的打包清单
 * 抄进本包,并且会随宿主换版本持续腐烂)。
 *
 * 所以这里只顶替**模块名**,形状照真身写:
 * `packages/client/ui-primitives/src/icons/index.tsx` 的图标是
 * `(props: {size?, className?}) => svg`(默认 `size = 16`、`viewBox="0 0 16 16"`、
 * `fill: none`、自带 `aria-hidden="true"`,笔画色跟 `currentColor` 走)。
 *
 * ## 维护契约(加图标时照这条办)
 *
 * 本文件只需导出**产品代码真的 value-import 的那几个成员**。少一个 → 测试红;
 * 多一个 → 一份永远没人核对的假契约。所以**不要**预先铺开真身的导出面。
 * 形状若漂移(比如宿主把 `size` 改名),jsdom 这一层**测不出来** —— 它测的是
 * 「我们的代码在拿到这个模块时怎么用它」,不是「宿主模块长什么样」。
 *
 * @module tests/client/helpers/primitives-stub
 */

import { cloneElement, createElement, Fragment, forwardRef, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 与真身 `icons/props.ts` 的 `IconProps` 同形(只声明我们真的会传的两个)。 */
export interface IconProps {
  /** 边长(px);省略时用 16,与真身 `IconCloseOutlineArtwork` 的画布一致。 */
  readonly size?: number | undefined;
  /** 额外类名;颜色跟 `currentColor` 走。 */
  readonly className?: string | undefined;
}

/** 等宽字体里的快捷键标签形状(只覆盖我们真的会传的字段)。 */
export interface StubTooltipProps {
  /** 气泡文字;函数形式只在显示时求值。 */
  readonly label: string | (() => string);
  readonly side?: 'right' | 'bottom' | 'top';
  /** 真身用 portal 逃出裁剪容器;替身直接内联,用例只关心文字。 */
  readonly portal?: boolean;
  /** 显示延迟(真身是毫秒);替身忽略延迟,立即显示。 */
  readonly delayMs?: number;
  readonly disabled?: boolean;
  readonly children: ReactElement<{
    onMouseEnter?: (event: unknown) => void;
    onMouseLeave?: (event: unknown) => void;
    onFocus?: (event: unknown) => void;
    onBlur?: (event: unknown) => void;
  }>;
}

/**
 * 宿主 `Tooltip` 的最小替身。
 *
 * **只实现我们依赖的那条契约**:hover/focus 时锚点旁边出现 `role="tooltip"` 的
 * 气泡文字。真身的延时、定位、portal、`ResizeObserver` 消除抖动都属上游;替身
 * 复刻它们只会养第二套实现。
 */
export function Tooltip({ label, side = 'right', disabled = false, children }: StubTooltipProps) {
  const [shown, setShown] = useState(false);
  const text = typeof label === 'function' ? label() : label;
  const anchor = cloneElement(children, {
    onMouseEnter: (event: unknown) => { children.props.onMouseEnter?.(event); if (!disabled) setShown(true); },
    onMouseLeave: (event: unknown) => { children.props.onMouseLeave?.(event); setShown(false); },
    onFocus: (event: unknown) => { children.props.onFocus?.(event); if (!disabled) setShown(true); },
    onBlur: (event: unknown) => { children.props.onBlur?.(event); setShown(false); },
  });
  return createElement(Fragment, null, anchor, shown
    ? createElement('span', { role: 'tooltip', 'data-side': side, className: 'stub-tooltip' }, text)
    : null);
}

/**
 * 宿主 `MenuSurface` 的最小替身：一张菜单材质的卡片。
 *
 * 真身在 macOS 上还要在卡片后面铺一层不透明背衬；替身只保留 div 与 ref。
 */
export const MenuSurface = forwardRef<HTMLDivElement, {
  readonly className?: string;
  readonly children?: ReactNode;
  readonly role?: string;
  readonly 'aria-label'?: string;
}>(function MenuSurface({ className, children, ...rest }, ref) {
  return createElement('div', { ...rest, ref, className }, children);
});

/** 关闭窗口的图标(真身同名导出的最小替身)。 */
export function IconCloseOutlineRegular({ size = 16, className }: IconProps) {
  return createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    className,
    xmlns: 'http://www.w3.org/2000/svg',
    'aria-hidden': 'true',
    strokeWidth: 1,
  }, [
    createElement('path', { key: 'a', d: 'M2.5 2.5L13.5 13.5', stroke: 'currentColor' }),
    createElement('path', { key: 'b', d: 'M13.5 2.5L2.5 13.5', stroke: 'currentColor' }),
  ]);
}

/** 菜单项的替身形状(只覆盖我们使用的 id/label)。 */
export interface StubMenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly disabled?: boolean;
}

/**
 * 宿主 `Menu` 的最小替身。测试只断言「锚点存在、打开后出现 menuitem、点选回调」,
 * 不复制真身的光标/焦点逻辑;那部分由宿主自己的测试负责。
 */
export function Menu({ open, anchor, items = [], onSelect, onClose, listClassName }: {
  readonly open: boolean;
  readonly anchor: ReactNode;
  readonly items?: readonly StubMenuItem[];
  readonly onSelect?: (id: string) => void;
  readonly onClose?: () => void;
  readonly listClassName?: string;
}) {
  // listClassName 是唯一能到达弹层卡片的样式钩子:替身把它挂到 role=menu 上,
  // 用例才能断言「菜单 max-width」这条约定真的接上了(真身把它挂在卡片上)。
  return createElement('span', { className: 'stub-menu' }, anchor, open ? createElement('div', { role: 'menu', className: listClassName }, items.map((item) => createElement('button', {
    key: item.id,
    type: 'button',
    role: 'menuitem',
    disabled: item.disabled === true,
    onClick: () => { onSelect?.(item.id); onClose?.(); },
  }, item.label))) : null);
}


/**
 * 宿主 `Modal` 的最小替身。
 *
 * **只实现我们依赖的那条契约**:打开时 portal 到 body、`role="dialog"` +
 * `aria-modal` + `aria-label`,关闭按钮、遮罩与 Esc 三路都调 `onClose`。
 *
 * 真身的层栈(只关最上层)、Tab 圈禁、焦点归还、IME 守卫、`data-modal-autofocus`
 * 都是**上游契约**,这里**不复刻** —— 复刻就等于在替身里养第二套实现,而它永远不会
 * 跟着宿主升级。断言那些行为属于上游的测试;我们只测「关命令到达我们这里之后
 * 我们怎么处理」(例如忙碌时拒绝关闭)。
 */
export function Modal({ open, onClose, title, closeLabel, children, className, headless = false, footer, contentClassName }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly closeLabel?: string;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly headless?: boolean;
  readonly footer?: ReactNode;
  readonly contentClassName?: string;
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    createElement('div', { className: 'stub-modal-root' },
      createElement('div', { className: 'stub-modal-mask', 'data-testid': 'stub-modal-mask', 'aria-hidden': 'true', onClick: onClose }),
      createElement('div', { className, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        headless === true ? children : createElement('div', { className: 'stub-modal-chrome' },
          createElement('header', null,
            createElement('h2', null, title),
            closeLabel === undefined ? null : createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×')),
          createElement('div', { className: contentClassName }, children),
          footer === undefined ? null : createElement('footer', null, footer)))),
    document.body,
  );
}

/**
 * 宿主 `useModalLayer` 的最小替身:打开时 Esc 调一次关闭命令。
 *
 * 焦点圈禁与层栈同样属于上游;抽屉自己的布局与关闭守卫才是我们要测的。
 * @param _dialog - 弹层根(真身用它圈禁焦点,替身不用)。
 * @param open - 是否启用。
 * @param onClose - 关闭命令。
 */
export function useModalLayer(_dialog: { readonly current: HTMLElement | null }, open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [open, onClose]);
}
