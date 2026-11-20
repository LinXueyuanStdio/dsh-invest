/**
 * 宿主服务的读取与形状再证。
 *
 * 每个函数只做一件事:把未知值收窄成我们声明过的面,证不过就返回 undefined。
 * 失败开放 —— 一次探测失误只该让某个能力缺席,不该让首页整页消失。
 *
 * @module dsh-invest-home/client/services
 */
import type { ClientCtx, InvestNavFace, LocaleFace, SlotsLike } from './types.js';
/** 把未知值收窄成普通对象(数组不算)。 */
export declare function asRecord(value: unknown): Record<string, unknown> | null;
/** 取出席位系统并再证形状(走静态 inject 里的 `slots`,所以是合法属性访问)。 */
export declare function slotsOf(ctx: ClientCtx): SlotsLike | undefined;
/** 语言面。 */
export declare function localeFaceOf(value: unknown): LocaleFace | undefined;
/** `ctx.invest` 的导航面。 */
export declare function navFaceOf(value: unknown): InvestNavFace | undefined;
/**
 * 浏览器侧行为上报口(`ctx.invest.report`)。
 *
 * 首页不 value-import 核心,所以上报必须经这个窄口;核心缺席时返回 undefined,
 * 页面照常,只是不报。
 * @param value - `ctx.invest` 原始值。
 * @returns 上报函数,或 undefined。
 */
export declare function reportFaceOf(value: unknown): ((event: string, fields: Record<string, string | number | boolean>) => void) | undefined;
