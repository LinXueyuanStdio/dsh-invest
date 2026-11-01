/**
 * 插件契约的公开面。
 *
 * 子插件只从这里 import（连同核心根入口的类型面）；`./atom` / `./source` 等
 * 子模块是为了 diff 可读，不是为了绕过契约。
 *
 * @module dsh-invest/shared/plugin
 */

export * from './atom.ts';
export * from './capability.ts';
export * from './catalog.ts';
export * from './chart.ts';
export * from './contribution.ts';
export * from './credential.ts';
export * from './engine.ts';
export * from './exchange.ts';
export * from './executor.ts';
export * from './guard.ts';
export * from './icon.ts';
export * from './kinds.ts';
export * from './lake.ts';
export * from './ports.ts';
export * from './source.ts';
export * from './vela.ts';

export type { Failure, FailureKind, Result } from '../market/result.ts';
export { failure, retryableOf } from '../market/result.ts';
export type { AssetClass, InstrumentKey } from '../market/ids.ts';
export {
  formatInstrument,
  instrumentIdOf,
  instrumentKey,
  parseInstrument,
} from '../market/ids.ts';
export type { Bar, RangeSpec } from '../market/series.ts';
export type { EpochMs, Resolution } from '../market/time.ts';
export { isResolution, normalizeResolution, resolutionMs } from '../market/time.ts';
export type { LocalizedText } from '../locale.ts';
