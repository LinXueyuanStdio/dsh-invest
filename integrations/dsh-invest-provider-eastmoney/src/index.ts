/**
 * 宿主半入口:把东方财富的场内 ETF 行情注册进核心的微内核。
 *
 * 两个面:
 *  · `ctx.invest.provideVenues` —— 公开 K 线 venue(图表 / 自选 / 标的目录)与它的
 *    详情切面(A 股个股新闻/F10、场内 ETF 基金资料/盘口);
 *  · `ctx.invest.provideDatasets` —— 发现页卡片要的横截面榜单(涨幅/板块/涨停/资金流)。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识东财;缺了这个包,图表里就没有 `EASTMONEY`。
 *
 * @module dsh-invest-provider-eastmoney
 */

import type { InvestHostCtx } from 'dsh-invest';
import { eastmoneyDatasets } from './host/datasets.ts';
import { eastmoneyManifests } from './shared/manifest.ts';

/**
 * 在 `ctx.effect` 里注册；effect 在回调之后抛错时显式撤销，避免注册活过插件生命周期。
 * @param ctx - 宿主 context（只需要 effect）。
 * @param label - effect 的诊断名。
 * @param register - 真正的注册；返回值就是它的 disposer。
 */
function registerVenueEffect(
  ctx: { effect(callback: () => (() => void) | void, label: string): unknown },
  label: string,
  register: () => (() => void) | undefined,
): void {
  let dispose: (() => void) | undefined;
  try {
    ctx.effect(() => {
      dispose = register();
      return dispose;
    }, label);
  } catch (error) {
    if (typeof dispose === 'function') dispose();
    throw error;
  }
}

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-eastmoney';

/** 行情与详情都在同一份 manifest 里；不再有跨 venue 的 `provideDetail`。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  registerVenueEffect(ctx, 'eastmoney:venues', () => ctx.invest.provideVenues(eastmoneyManifests()));
  // dataset 与 venue 是两套身份（没有 symbol/周期轴），所以分两次注册；
  // 各自随 provider fiber 撤销，缺一个不影响另一个。
  registerVenueEffect(ctx, 'eastmoney:datasets', () => ctx.invest.provideDatasets(eastmoneyDatasets()));
}
