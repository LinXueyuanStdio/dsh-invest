/**
 * 脚本引擎的元数据面(双半共享)。
 *
 * 第一版只有这里 —— `investEngines` 的执行体(`InvestEngine`)属于 `dsh-invest-pine`,
 * 核心只认识「有哪些引擎可用」,不认识它的实现。这条边界是许可证要求的结构投影:
 * AGPL 的运行时不能进 MIT 的核心。
 *
 * @module dsh-invest/shared/engines
 */

import type { ActionSide } from './actions.ts';

/** 一个已注册引擎的可序列化描述,进 `list_actions` 的 `engines`。 */
export interface EngineInfo {
  /** 语言 id,例如 `pine`。 */
  readonly language: string;
  /** 在哪一侧注册的。 */
  readonly side: ActionSide;
  /** 是否支持增量重算(只有图表适配器有)。 */
  readonly incremental?: boolean;
}
