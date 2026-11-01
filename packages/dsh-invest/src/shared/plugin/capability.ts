/**
 * 能力：**静态目录**与**探针结果**分开。
 *
 * 之前 `ExchangeCapabilitySettings` 同时装目录字段（label/kind/market）与探针
 * 结果（available/state/message），于是「插件卸载后旧连接怎么画」和「这次探针
 * 答了什么」搅在一起。现在：
 *   · `CapabilityRef`  只来自描述符，纯静态；
 *   · `CapabilityProbe` 只来自探针，可持久化；
 *   · 界面按 id join，插件缺席时用 probe 的 id + 原始 state。
 *
 * @module dsh-invest/shared/plugin/capability
 */

import type { LocalizedText } from '../locale.ts';
import type { AccountState } from '../trading/index.ts';
import type { Identified } from './atom.ts';
import type { CapabilityKind, MarketType } from './kinds.ts';

/** 目录里的一项能力。 */
export interface CapabilityRef extends Identified<'capability'> {
  readonly label: LocalizedText;
  readonly kind: CapabilityKind;
  readonly marketType: MarketType;
}

/** 一次探针的结论。 */
export interface CapabilityProbe extends Identified<'capability'> {
  readonly available: boolean;
  readonly state?: AccountState;
  readonly message?: string;
}
