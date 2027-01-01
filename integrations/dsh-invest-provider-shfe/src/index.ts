/**
 * 宿主半入口：把上期所的横截面数据面注册进核心的微内核。
 *
 * 一个面：`ctx.invest.provideDatasets`。日行情 / 期权 / 持仓排名都是「某交易日的一张表」，
 * 没有标的与周期轴。
 *
 * 使用交易所发布的日表 JSON 和库存周报静态文件。
 *
 * @module dsh-invest-provider-shfe
 */

import type { InvestHostCtx } from 'dsh-invest';
import { shfeDatasets } from './host/datasets.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-shfe';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    shfeDatasets().map((provider) => ({ ...provider, plugin: name })),
  ), 'shfe:datasets');
}
