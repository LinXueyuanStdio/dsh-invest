/**
 * 首页对下游插件的**纯类型**契约入口:`import type { ... } from 'dsh-invest-home/client/service'`。
 *
 * 与核心的 `dsh-invest/client/service` 同一条纪律:这里**不许**出现任何值导出。
 * 子插件 value-import 本路径会把首页的整份浏览器半打进自己的产物(两份 React 树、
 * 两份注册表)。`scripts/build.mjs` 的自检与 provider 包的类型检查一起守这条。
 *
 * @module dsh-invest-home/client/service
 */

export type { Translate } from './i18n.ts';
export type { SlotsLike, LocaleFace } from './types.ts';
export type {
  InvestHomeAccountProps,
  InvestHomeAccountProtocol,
  InvestHomeAccountSnapshot,
  InvestHomeAccountStatus,
  InvestHomeRegistry,
  InvestHomeUser,
} from './account.ts';
export type { InvestHomeTabProps } from './tab.ts';
export type { HomeTab } from './slots.ts';

/**
 * tablist 席位名的**字面量类型**。
 *
 * 它是契约的一部分,但这里不能导出值(本文件禁止值导出)。下游可以写
 * `const NAME: HomeTabsSlotName = 'dsh-invest-home.tabs'` —— 如果首页改了名字,
 * 下游的 typecheck 会当场红,而不是等运行期「注册了但没出现」。
 */
export type HomeTabsSlotName = 'dsh-invest-home.tabs';
