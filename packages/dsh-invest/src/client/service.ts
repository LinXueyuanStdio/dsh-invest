/**
 * 子插件的**类型入口**(type-only barrel)。
 *
 * 子插件这样用:
 *
 * ```ts
 * import type { InvestWorkbenchServiceLike, WatchlistItem } from 'dsh-invest/client/service'
 * ```
 *
 * 它存在的唯一理由是给「只许 `import type` 核心」这条纪律一个稳定路径:
 * `dsh-invest/client` 是**运行期**入口(value-import 会把核心打进子插件产物),
 * 而这里全部是 `export type`,编译后一行都不剩。
 *
 * ⚠️ 本文件**不许**出现任何值导出。构建期由 `scripts/build.mjs` 的纯度门与
 * `tests/build/watchlist-entry.spec.ts` 一起拦它 —— 一旦有人在这里加一个函数,
 * 子插件就可能静默拿到第二份核心状态(两份注册表、两次 UI 注册)。
 *
 * @module dsh-invest/client/service
 */

export type * from './invest/types.ts';
export type * from './instrument/types.ts';
export type * from './invest/nav.ts';
export type * from './invest/watchlist.ts';
export type * from './invest/scope.ts';
export type * from './types.ts';
export type * from '../shared/watchlist.ts';
export type * from '../shared/market/ids.ts';
export type * from '../shared/chart-contributions/types.ts';
export type * from '../shared/log.ts';
export type * from '../shared/observability.ts';
