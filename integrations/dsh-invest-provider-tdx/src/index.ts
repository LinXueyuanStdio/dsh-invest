/**
 * 宿主半入口：把通达信官网的每日盘后包注册进核心的微内核。
 *
 * 一个面：`ctx.invest.provideDatasets`。盘后包是「某交易日的全市场一张表」，
 * 没有标的与周期轴；单只证券的 K 线留给图表侧的 venue，不在这里。
 *
 * 只走官网按日发布的静态 zip，没有 API Key、没有网页抓取。
 *
 * @module dsh-invest-provider-tdx
 */

import type { InvestHostCtx } from 'dsh-invest';
import { tdxDatasets } from './host/datasets.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-tdx';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    tdxDatasets().map((provider) => ({ ...provider, plugin: name })),
  ), 'tdx:datasets');
}
