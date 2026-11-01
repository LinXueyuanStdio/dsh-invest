/**
 * 一个插件可以一次提交的全部贡献。
 *
 * 插件入口从「四次 `ctx.inject` + 四份 register 助手」变成一次 `contribute()`；
 * 逐面动态注入、逐条注册、`effect` 包住、失败隔离都在 SDK 里做一次。
 *
 * @module dsh-invest/shared/plugin/contribution
 */

import type { EngineContribution } from './engine.ts';
import type { ExchangeContribution } from './exchange.ts';
import type { ExecutorContribution } from './executor.ts';
import type { LakeContribution } from './lake.ts';
import type { SourceContribution } from './source.ts';

/** 一个插件的贡献清单。 */
export interface PluginContribution {
  readonly sources?: readonly SourceContribution[];
  readonly exchanges?: readonly ExchangeContribution[];
  readonly executors?: readonly ExecutorContribution[];
  readonly lake?: readonly LakeContribution[];
  readonly engines?: readonly EngineContribution[];
}
