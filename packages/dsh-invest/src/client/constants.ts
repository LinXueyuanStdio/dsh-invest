/**
 * 浏览器半的共享常量。
 *
 * 单独成文件是为了**打断循环 import**:`index.ts` 注册席位(要知道 tab id),
 * 组件要读命名空间,而组件若从 `index.ts` import 就会绕回来。
 * @module dsh-invest/client/constants
 */

/**
 * 本插件的命名空间。
 *
 * 一个字符串同时充当三个角色,这不是巧合而是**必须如此**:
 *  · 右侧栏 tab 类型 id / 席位 key;
 *  · 字典命名空间(`ctx.locale.register`);
 *  · Host 侧设置命名空间 —— 它等于 loader 行的 entry id,也就是
 *    `cordis.patch.yml` 里的 `id` 与 `package.json` 的包名。
 *
 * `ctx.configForms.get(namespace)` 按 **entry id** 取绑定,所以第三个角色改成
 * 别的字符串就会拿到一个空表单(界面能画,但永远读不到也写不进)。
 */
export const NAMESPACE = 'dsh-invest';

/** 右侧栏 tab 类型 id(与 {@link NAMESPACE} 同值,单独导出只为让语义在调用点可读)。 */
export const TAB_ID = NAMESPACE;

/**
 * 投资策略 tab 的类型 id(kind 同值)。
 *
 * 与 {@link TAB_ID} 是**两个**类型而不是一个类型的两个地址:交易工作区要在自己的
 * tab 里常驻,而 `sidebarRight.openTab(kind)` 按类型开页。它不进字典命名空间 ——
 * 那是 {@link NAMESPACE} 的第三个角色,只属于设置面。
 */
export const STRATEGY_TAB_ID = 'dsh-invest-strategy';

/**
 * 自选 tab 的类型 id(kind 同值),由 `dsh-invest-watchlist` 注册。
 *
 * 核心只负责按 kind 打开它,不拥有这个 tab —— 这里刻意不 import 子插件:那会让
 * 核心反向依赖一个可选插件。子插件没装时 `openTab` 会被宿主拒绝(「没有这个
 * 类型」),按钮仍然可见,所以不能假设它一定能开。
 */
export const WATCHLIST_TAB_ID = 'dsh-invest-watchlist';
