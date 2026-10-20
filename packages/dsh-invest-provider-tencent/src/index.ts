/**
 * 宿主半入口:把腾讯 A 股 / 指数 K 线注册进核心的 `investSources`。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识腾讯;缺了这个包,图表里就没有 `TENCENT.HOST`。
 *
 * @module dsh-invest-provider-tencent
 */

import { tencentVenue } from './host/venue.ts';
import {
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './shared/descriptor.ts';
import { registerSource, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-tencent';

/**
 * 插件入口。
 *
 * 只做一件事:动态注入 `investSources` 并注册。服务没到、形状不符、没有 effect,
 * 都只告警 —— 本包的失败不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: CtxLike): void {
  registerSource(ctx, {
    id: SOURCE_ID,
    label: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'equity',
    marketType: 'stock',
    order: 10,
    venue: tencentVenue(),
  });
}
