/**
 * 宿主半入口:把腾讯 A 股 / 指数行情注册进核心的微内核。
 *
 * 两个面:
 *  · `investSources`    —— 公开 K 线 venue(图表 / 自选 / 标的目录)
 *  · `investLakeVenues` —— 日线历史采集驱动
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识腾讯;缺了这个包,图表里就没有 `TENCENT.HOST`,湖里也没有
 * `tencent/stock` 这一格。
 *
 * @module dsh-invest-provider-tencent-finance
 */

import type { InvestHostCtx } from 'dsh-invest';
import { tencentDetailProvider } from './host/detail.ts';
import { createTencentStockDriver } from './host/lake.ts';
import { registerAll } from './shared/register.ts';
import { tencentManifests } from './shared/manifest.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-tencent-finance';

/** 注册面是静态依赖；湖/详情仍各自动态注入（它们可以缺席）。 */
export const inject = ['invest'];

/**
 * 插件入口。
 *
 * 两个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  // 行情源：一份 manifest（catalog + history），注册随 provider fiber 撤销。
  ctx.effect(() => ctx.invest.provideVenues(tencentManifests()), 'tencent:venues');

  // 湖驱动与详情 provider 仍是旧服务面；两者各自动态注入、缺席只告警。
  registerAll(ctx, {
    lakeDrivers: [(http) => createTencentStockDriver(http)],
    details: [tencentDetailProvider()],
  });
}
