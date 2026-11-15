/**
 * 宿主半入口：把深交所 ETF 行情注册进核心的注册面。
 *
 * 一个面：`ctx.invest.provideVenues` —— 一份 manifest（catalog + history）。
 * 本模块只 import type，不 value-import 核心；核心不认识深交所。
 *
 * @module dsh-invest-provider-szse
 */

import type { InvestHostCtx } from 'dsh-invest';
import { szseManifests } from './shared/manifest.ts';

/**
 * 在 `ctx.effect` 里注册；effect 在回调之后抛错时显式撤销，避免注册活过插件生命周期。
 * @param ctx - 宿主 context（只需要 effect）。
 * @param label - effect 的诊断名。
 * @param register - 真正的注册；返回值就是它的 disposer。
 */
function registerVenueEffect(
  ctx: { effect(callback: () => (() => void) | void, label: string): unknown },
  label: string,
  register: () => (() => void) | undefined,
): void {
  let dispose: (() => void) | undefined;
  try {
    ctx.effect(() => {
      dispose = register();
      return dispose;
    }, label);
  } catch (error) {
    if (typeof dispose === 'function') dispose();
    throw error;
  }
}

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-szse';

/** 静态注入注册面；核心不在时保持 pending，而不是降级成一个空插件。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  registerVenueEffect(ctx, 'szse:venues', () => ctx.invest.provideVenues(szseManifests()));
}
