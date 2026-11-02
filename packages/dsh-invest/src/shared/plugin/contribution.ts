/**
 * 一个插件可以一次提交的全部贡献。
 *
 * 插件入口从「四次 `ctx.inject` + 四份 register 助手」变成一次 `contribute()`；
 * 逐面动态注入、逐条注册、`effect` 包住、失败隔离都在 SDK 里做一次。
 *
 * @module dsh-invest/shared/plugin/contribution
 */

import type { Engine } from './engine.ts';
import type { Exchange } from './exchange.ts';
import type { Executor } from './executor.ts';
import type { LakeDriver } from './lake.ts';
import type { Source } from './source.ts';

/** 一个插件的贡献清单。 */
/** 一个插件的贡献清单；每一项都是 `Facet<descriptor, behavior>`。 */
export interface PluginContribution {
  readonly sources?: readonly Source[];
  readonly exchanges?: readonly Exchange[];
  readonly executors?: readonly Executor[];
  readonly lake?: readonly LakeDriver[];
  readonly engines?: readonly Engine[];
}
