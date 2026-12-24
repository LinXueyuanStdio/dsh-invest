/**
 * 宿主半入口：把 World Bank 的数据注册进核心的微内核。
 *
 * 两个面，同一个 `ctx.invest.provideDatasets`：
 *  - Pink Sheet 商品月度价 xlsx → `worldbank:commodities`；
 *  - Open Data API v2 的六个 dataset → `worldbank:indicator` / `worldbank:indicators` /
 *    `worldbank:countries` / `worldbank:sources` / `worldbank:dimensions` /
 *    `worldbank:snapshot`。
 *
 * 它们都是「一张表 = 一个横截面」或按指标取序列，没有可交易标的与周期轴；塞进 venue
 * 会把指标写成标的。
 *
 * @module dsh-invest-provider-worldbank
 */

import type { InvestHostCtx } from 'dsh-invest';
import { worldbankDatasets } from './host/datasets.ts';
import { worldbankOpenDatasets } from './host/indicators.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-worldbank';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    [...worldbankDatasets(), ...worldbankOpenDatasets()].map((provider) => ({ ...provider, plugin: name })),
  ), 'worldbank:datasets');
}
