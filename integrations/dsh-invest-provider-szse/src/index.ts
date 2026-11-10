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

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-szse';

/** 静态注入注册面；核心不在时保持 pending，而不是降级成一个空插件。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(szseManifests()), 'szse:venues');
}
