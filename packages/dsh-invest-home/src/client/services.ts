/**
 * 宿主服务的读取与形状再证。
 *
 * 每个函数只做一件事:把未知值收窄成我们声明过的面,证不过就返回 undefined。
 * 失败开放 —— 一次探测失误只该让某个能力缺席,不该让首页整页消失。
 *
 * @module dsh-invest-home/client/services
 */

import type { ClientCtx, InvestNavFace, LocaleFace, SlotsLike } from './types.ts';

/** 把未知值收窄成普通对象(数组不算)。 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 取出席位系统并再证形状(走静态 inject 里的 `slots`,所以是合法属性访问)。 */
export function slotsOf(ctx: ClientCtx): SlotsLike | undefined {
  const slots = ctx.slots;
  if (slots === undefined) return undefined;
  if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined;
  return slots;
}

/** 语言面。 */
export function localeFaceOf(value: unknown): LocaleFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face.register !== 'function') return undefined;
  if (typeof face.bind !== 'function') return undefined;
  if (typeof face.getSnapshot !== 'function') return undefined;
  if (typeof face.subscribe !== 'function') return undefined;
  return value as LocaleFace;
}

/** `ctx.invest` 的导航面。 */
export function navFaceOf(value: unknown): InvestNavFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (!Array.isArray(face['features'])) return undefined;
  const nav = asRecord(face['nav']);
  if (nav === null) return undefined;
  if (typeof nav['register'] !== 'function' || typeof nav['show'] !== 'function') return undefined;
  return value as InvestNavFace;
}
