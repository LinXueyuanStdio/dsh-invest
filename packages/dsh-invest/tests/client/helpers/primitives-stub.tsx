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

import { createElement, type ReactNode } from 'react';

/** 与真身 `icons/props.ts` 的 `IconProps` 同形(只声明我们真的会传的两个)。 */
export interface IconProps {
  /** 边长(px);省略时用 16,与真身 `IconCloseOutlineArtwork` 的画布一致。 */
  readonly size?: number | undefined;
  /** 额外类名;颜色跟 `currentColor` 走。 */
  readonly className?: string | undefined;
}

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
