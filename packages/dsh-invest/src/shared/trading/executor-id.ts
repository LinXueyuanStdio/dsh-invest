/**
 * 执行器 id 的构造与解析 —— host 半与浏览器半共用这一份。
 *
 * 格式是 `<mode>:<venue>:<marketType>`，但 `marketType` 允许自带 `:`（日线变体是
 * `paper:binance:spot:1d`），所以「三段」不是格式保证：只有**首段是已知模式**时才
 * 按执行器读，其余形状一律当不透明 venue —— 否则账户 id（`paper:<sessionId>`）与
 * 裸 venue（`binance`）都会被误读成执行器。
 *
 * @module dsh-invest/shared/trading/executor-id
 */

import type { ExecutionMode } from './types.ts';

/** 已知执行模式；与 {@link ExecutionMode} 同源。 */
export const EXECUTION_MODES: readonly ExecutionMode[] = ['paper', 'testnet', 'live'];

/**
 * 判断一个字符串是不是已知执行模式。
 * @param value - 待判定的段。
 * @returns 是模式时为 true。
 */
export function isExecutionMode(value: string): value is ExecutionMode {
  return (EXECUTION_MODES as readonly string[]).includes(value);
}

/** 解析结果；`mode` 缺席表示这串不是执行器 id。 */
export interface ExecutorIdParts {
  readonly mode?: ExecutionMode;
  readonly venue: string;
  /** 第三段起原样接回；`marketType` 本身允许含 `:`。 */
  readonly marketType?: string;
}

/**
 * 拆一个执行器 id。
 * @param id - 原始 id（容忍首尾空白）。
 * @returns 拆出的段；认不出模式时整串作 venue。
 */
export function parseExecutorId(id: string): ExecutorIdParts {
  const value = id.trim();
  const parts = value.split(':').map((part) => part.trim());
  const first = parts[0] ?? '';
  if (parts.length < 2 || !isExecutionMode(first)) return { venue: value };
  const venue = parts[1] ?? '';
  const marketType = parts.slice(2).join(':');
  return {
    mode: first,
    venue,
    ...(marketType === '' ? {} : { marketType }),
  };
}

/**
 * 拼一个执行器 id。
 *
 * `testnet` / `live` 共用实现但必须是两个 id；否则凭据、账户、审计会互相覆盖。
 * @param mode - 执行模式。
 * @param venue - 行情 venue。
 * @param marketType - 规范市场键。
 * @returns `<mode>:<venue>:<marketType>`。
 * @throws venue / marketType 为空或含 `:` 时抛错 —— 那会让 id 读不回来。
 */
export function executorIdOf(mode: ExecutionMode, venue: string, marketType: string): string {
  if (venue === '' || marketType === '' || venue.includes(':')) {
    throw new TypeError('executor id invalid');
  }
  return `${mode}:${venue}:${marketType}`;
}

/**
 * 从 id 读执行模式。
 * @param id - 执行器 id。
 * @returns 首段是已知模式时返回它；否则 undefined。
 */
export function modeOfExecutorId(id: string): ExecutionMode | undefined {
  return parseExecutorId(id).mode;
}

/**
 * 执行器/账户 id 里的 venue 段。
 *
 * 两种写法：执行器 id `<mode>:<venue>:<marketType>`，旧账户 id `<venue>:<market>`
 * （没有模式前缀）。后者 `parseExecutorId` 会把整串当 venue，所以这里单独认一次
 * 两段形态 —— 全链路只此一处认旧账户 id。
 * @param id - 执行器或账户 id。
 * @returns venue；认不出时空串。
 */
export function venueOfExecutorId(id: string): string {
  const value = id.trim();
  const parsed = parseExecutorId(value);
  if (parsed.mode !== undefined) return parsed.venue;
  const parts = value.split(':');
  return parts.length === 2 ? (parts[0] ?? '') : parsed.venue;
}
