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

import { tencentDetailProvider } from './host/detail.ts';
import { createTencentStockDriver } from './host/lake.ts';
import { tencentVenue } from './host/venue.ts';
import {
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './shared/descriptor.ts';
import { registerAll, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-tencent-finance';

/**
 * 插件入口。
 *
 * 两个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: CtxLike): void {
  registerAll(ctx, {
    sources: [{
      descriptor: {
        id: SOURCE_ID,
        label: SOURCE_LABEL,
        description: SOURCE_DESCRIPTION,
        assetClass: 'equity',
        marketType: 'stock',
        order: 10,
      },
      venue: tencentVenue(),
    }],
    lakeDrivers: [(http) => createTencentStockDriver(http)],
    details: [tencentDetailProvider()],
  });
}
