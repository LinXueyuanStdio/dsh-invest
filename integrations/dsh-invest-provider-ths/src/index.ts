/**
 * 宿主半入口：把同花顺的人气热榜注册进核心的微内核。
 *
 * 一个面：`ctx.invest.provideDatasets`。没有 venue —— 榜单没有标的与周期轴，
 * 塞进 venue 会把「一张表」写成「一条序列」。
 *
 * @module dsh-invest-provider-ths
 */

import type { InvestHostCtx } from 'dsh-invest';
import { thsDatasets } from './host/datasets.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-ths';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    thsDatasets().map((provider) => ({ ...provider, plugin: name })),
  ), 'ths:datasets');
}
