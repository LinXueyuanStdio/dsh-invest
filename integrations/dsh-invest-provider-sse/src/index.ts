/**
 * 宿主半入口:把上交所的场内 ETF 行情注册进核心的微内核。
 *
 * 一个面:`investSources` —— 公开 K 线 venue(图表 / 自选 / 标的目录)。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识上交所;缺了这个包,图表里就没有 `SSE.HOST`。
 *
 * @module dsh-invest-provider-sse
 */

import { sseVenue } from './host/venue.ts';
import {
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './shared/descriptor.ts';
import { registerSource, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-sse';

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: CtxLike): void {
  registerSource(ctx, {
    descriptor: {
      id: SOURCE_ID,
      label: SOURCE_LABEL,
      description: SOURCE_DESCRIPTION,
      assetClass: 'etf',
      marketType: 'stock',
      // 东财 20,腾讯 10:沪市 ETF 排在它们之后,设置页不抢前面两行。
      order: 30,
    },
    venue: sseVenue(),
  });
}
