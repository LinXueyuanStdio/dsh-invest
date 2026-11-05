/**
 * 宿主半入口:把东方财富的场内 ETF 行情注册进核心的微内核。
 *
 * 一个面:`investSources` —— 公开 K 线 venue(图表 / 自选 / 标的目录)。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识东财;缺了这个包,图表里就没有 `EASTMONEY.HOST`。
 *
 * @module dsh-invest-provider-eastmoney
 */

import { eastmoneyDetailProvider } from './host/detail.ts';
import { eastmoneyVenue } from './host/venue.ts';
import {
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './shared/descriptor.ts';
import { registerDetails, registerSources, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-eastmoney';

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: CtxLike): void {
  registerSources(ctx, [{
    descriptor: {
      id: SOURCE_ID,
      label: SOURCE_LABEL,
      description: SOURCE_DESCRIPTION,
      assetClass: 'etf',
      marketType: 'stock',
      order: 20,
    },
    venue: eastmoneyVenue(),
  }]);
  registerDetails(ctx, [eastmoneyDetailProvider()]);
}
