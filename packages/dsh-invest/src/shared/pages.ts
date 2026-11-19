/**
 * 宿主页面栈的**共享类型**（双半纯类型，无运行期代码）。
 *
 * 页面管理归 dsh-invest 核心（D-18）：插件注册页面组件、按 kind 打开整页，
 * 核心渲染在 workbench 的整页层里。entry 只带可序列化的 `kind`/`params`，
 * 为以后加 URL 薄层留路（本次不做 URL）。
 *
 * @module dsh-invest/shared/pages
 */

/** 页面栈落在哪个席位：右栏 tab 或左栏 main。 */
export type PageSeat = 'tab' | 'main';

/** 栈内一个页面的快照。 */
export interface PageEntry<P = unknown> {
  /** 栈内唯一，open 时生成。 */
  readonly id: string;
  /** 页面 kind（`home-card` / `instrument` / `plugin:<id>` ...）。 */
  readonly kind: string;
  /** 打开时的参数（须可序列化）。 */
  readonly params: P;
  /** 已解析的标题（host header 用）。 */
  readonly title: string;
  /** 共享元素 layoutId（卡片标题/图标 → 页面 header）；不填则不做共享元素。 */
  readonly sharedId?: string;
}
