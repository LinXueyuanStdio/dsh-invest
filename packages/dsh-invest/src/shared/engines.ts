/**
 * 脚本引擎的契约面(双半共享)。
 *
 * 这里只有**形状**:执行体(`InvestEngine`)由子插件实现(`dsh-invest-pine`),
 * 核心只认识「有哪些引擎可用」与「怎么调它」,不认识它怎么执行。这条边界是许可证
 * 要求的结构投影:AGPL 的运行时不能进 MIT 的核心。
 *
 * 因此 `velaEngine()` 的返回值刻意是 `unknown` —— 核心不 import Vela,也从不解释
 * 那个对象,只是原样转交给图表适配器。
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

/** 一根 K 线(引擎的输入单位)。 */
export interface EngineBar {
  /** epoch 毫秒。 */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** 一条指标线。`values` 与输入 bars 等长,缺失点是 `null` 而不是 `NaN`。 */
export interface EnginePlot {
  title: string;
  color?: string;
  values: (number | null)[];
}

/** 图上的一条标记(成交或信号)。 */
export interface EngineMarker {
  time: number;
  price: number;
  kind: 'buy' | 'sell' | 'signal';
  text?: string;
}

/** 一条告警。`line` 是脚本里的行号(拿得到就给)。 */
export interface EngineWarning {
  line?: number;
  message: string;
}

/** 一次脚本运行的产出。 */
export interface EngineOutput {
  plots: EnginePlot[];
  markers?: EngineMarker[];
  warnings?: EngineWarning[];
}

/** 引擎能做什么。清单里只暴露 `incremental`,但这三项决定了适配器的接法。 */
export interface EngineCapabilities {
  /** 支持只重算最后 N 根(图表拖动/实时更新时用)。 */
  incremental: boolean;
  /** 需要知道可视区间(只有图表适配器会要)。 */
  visibleRange: boolean;
  /** 接受 `inputs` 覆盖脚本声明的参数。 */
  inputs: boolean;
}

/**
 * 一个脚本引擎。
 *
 * `language` 同时是注册表的 id:同一个语言注册两次会抛错,而不是让后注册的静默赢。
 */
export interface InvestEngine {
  readonly language: string;
  readonly side: 'client' | 'host';
  readonly capabilities: EngineCapabilities;
  run(
    script: string,
    bars: readonly EngineBar[],
    opts?: { inputs?: Record<string, unknown>; signal?: AbortSignal },
  ): Promise<EngineOutput>;
  /** 图表适配器工厂;核心不 import Vela,只把它原样交给 `vela-controller`。 */
  velaEngine?(): unknown;
}
