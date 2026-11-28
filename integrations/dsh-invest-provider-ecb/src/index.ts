/**
 * 宿主半入口：把 ECB 的三条宏观序列注册进核心的微内核。
 *
 * 一个面：`ctx.invest.provideDatasets`。收益率曲线/关键利率/HICP 都是「一条时间轴
 * 上的百分数」，没有标的与 K 线周期轴，塞进 venue 会把一条统计序列写成一条可交易序列。
 *
 * @module dsh-invest-provider-ecb
 */

import type { InvestHostCtx } from 'dsh-invest';
import { ecbDatasets } from './host/datasets.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-ecb';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    ecbDatasets().map((provider) => ({ ...provider, plugin: name })),
  ), 'ecb:datasets');
}
