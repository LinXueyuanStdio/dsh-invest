/**
 * dsh-invest 浏览器半入口:注册官方右侧栏 tab 类型 + 正文席位 + 标题席位。
 *
 * 注册路径(照 dsh-client-ui-sidebar-right 的公开两阶段):
 *   1. `ctx.inject(['sidebarRightTabs'], …)` 等服务到位后,
 *      `tabs.register({ id, kind, title, guide })` —— 类型声明;
 *   2. `ctx.slots.inject('sidebar.right.pane.tab', …)` → `slots.register(…, Body)` —— 正文;
 *   3. `sidebar.right.pane.tab.title` 席位 —— chip 上的图标 + 名字(可选)。
 *
 * ## 为什么 `sidebarRightTabs` 走动态 `ctx.inject` 而不是静态 `inject` 数组
 *
 * cordis 的静态 `inject` 只有「必需」一种语义:声明了就**必须等到位**,
 * 而等待本身会挡住整条客户端启动链(表现是整个 Web UI 起不来)。
 * 右侧栏服务是真会来的,只是**比我们的 apply 晚** —— 所以:
 *   · 静态 inject ⇒ 太硬(服务不来就一起挂);
 *   · `ctx.get()` 采样一次 ⇒ 太早(服务晚到就永远不注册,且不报错);
 *   · `ctx.inject([...], cb)` ⇒ 正好:到了就注册,不来就什么都不做,不阻塞本插件激活。
 *
 * `slots` 是 UI 外壳的核心服务(界面在它就一定在),所以它留在静态 `inject` 里,
 * 这样 `ctx.slots` 是**合法**的属性访问(cordis 会拒绝访问未声明的服务属性)。
 * @module dsh-invest/client
 */

import { createElement, Fragment, type ReactElement } from 'react';
import type { ClientCtx, SidebarRightTabsLike } from './types.ts';
import { ensureStyles } from './styles.ts';
import { InvestPage } from './invest-page.tsx';

/** Cordis 插件名。 */
export const name = 'dsh-invest';

/**
 * 静态依赖:`slots` 是外壳核心服务,始终在位。
 *
 * 刻意**不含** `sidebarRightTabs` —— 见文件头注释那条「太硬/太早/正好」的取舍。
 */
export const inject = ['slots'];

/** 构建时间戳(由 scripts/build.mjs 通过 esbuild define 注入)。 */
declare const __BUILD_STAMP__: string | undefined;

/** 本产物的构建时间;未注入时回退为「未知」。 */
const BUILD_STAMP: string = typeof __BUILD_STAMP__ === 'string' ? __BUILD_STAMP__ : '未知';

/** 本插件在右侧栏里的 tab 类型 id(全局唯一)。 */
export const TAB_ID = 'dsh-invest';

/**
 * chip 上**显示**的 tab 名(不带 `dsh-` 前缀)。
 *
 * 与 {@link TAB_ID} 分开是刻意的:`TAB_ID` 是身份(席位 key、sidebar 布局记录里的键),
 * 改它等于让已存的布局认不出这个 tab;而这个常量只是给人看的名字。
 */
const TAB_TITLE = 'invest';

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件上下文。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  // 前端产物同样会陈旧:刷新页面会重新拉 lib/client.js,但**不会**重新拉 host 半。
  // 把构建时间打进控制台,便于对照「界面是新的、host 是旧的」这种版本错配。
  console.info(`[dsh-invest] client build ${BUILD_STAMP} UTC`);

  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest] ctx.inject 不可用,右侧栏 tab 未注册。');
    return;
  }

  /*
   * 子 fiber 的回调返回值即 disposer:cordis 在服务消失 / 插件卸载时按序清理,
   * 所以注册出来的 tab 类型与两个席位都不会留孤儿。
   */
  ctx.inject(['sidebarRightTabs'], function dshInvestSidebarTab(injected) {
    const tabs = injected.get('sidebarRightTabs') as SidebarRightTabsLike | undefined;
    if (tabs === undefined || typeof tabs.register !== 'function') {
      console.warn('[dsh-invest] sidebarRightTabs 到了但形状不符(没有 register),跳过 tab 注册。');
      return;
    }
    const slots = ctx.slots;
    if (slots === undefined) {
      console.warn('[dsh-invest] slots 不可用,右侧栏正文未注册。');
      return;
    }

    const disposeType = tabs.register({
      id: TAB_ID,
      kind: TAB_ID,
      priority: 'extension',
      title: () => TAB_TITLE,
      guide: [{
        order: 60,
        title: () => TAB_TITLE,
        icon: (props: { size?: number }) => investIcon(props?.size ?? 16),
      }],
    });

    const disposeBody = slots.inject('sidebar.right.pane.tab', () => slots.register({
      name: 'sidebar.right.pane.tab',
      key: TAB_ID,
    }, () => createElement(InvestPage, null)));

    /*
     * chip 上的图标 + 名字走**标题席位**,不是类型定义。
     *
     * 类型注册的字段里没有 `icon`(`icon` 只存在于 `guide` 的条目上,给胶囊用);
     * chip 的呈现归 `sidebar.right.pane.tab.title` 这一席。不注册这一席时,
     * 宿主用的是打开时捕获的纯文本标题 —— 能用,但没有图标。
     */
    const disposeTitle = slots.inject('sidebar.right.pane.tab.title', () => slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: TAB_ID,
    }, InvestTabTitle));

    console.info(`[dsh-invest] 右侧栏 tab 已注册 (${TAB_ID},build ${BUILD_STAMP} UTC)`);

    return () => {
      disposeTitle();
      disposeBody();
      disposeType();
    };
  });
}

/**
 * chip 上的标题:图标 + 名字。
 * @returns 标题节点。
 */
function InvestTabTitle(): ReactElement {
  return createElement(Fragment, null,
    createElement('span', {
      style: { color: 'var(--dsw-alias-label-tertiary)', display: 'flex', flex: 'none' },
    }, investIcon(16)),
    TAB_TITLE,
  );
}

/**
 * 投资图标(上升折线 + 基点),行内 SVG。
 *
 * 刻意**不**依赖宿主的图标包:`@deepseek-ai/*` 是同类外部依赖,为了一个 16px 的
 * 图标去建立一条 external 依赖(以及它在模块图里的顺序约束)不划算。
 * @param size - 边长(像素)。
 * @returns SVG 元素。
 */
function investIcon(size: number): ReactElement {
  return createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
    style: { flex: 'none' },
  },
  createElement('path', {
    d: 'M1.5 12.5 5 8.5l2.5 2.5L14.5 4',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }),
  createElement('path', {
    d: 'M10.5 4h4v4',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }));
}
