/**
 * 宿主半入口:把东方财富的场内 ETF 行情注册进核心的微内核。
 *
 * 一个面:`ctx.invest` —— 公开 K 线 venue(图表 / 自选 / 标的目录)。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识东财;缺了这个包,图表里就没有 `EASTMONEY.HOST`。
 *
 * @module dsh-invest-provider-eastmoney
 */

import type { InvestHostCtx } from 'dsh-invest';
import { eastmoneyDetailProvider } from './host/detail.ts';
import { eastmoneyManifests } from './shared/manifest.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-eastmoney';

/** 行情走 manifest；详情走 `provideDetail`（它没有市场轴，见 docs/mvp3 §00a）。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(eastmoneyManifests()), 'eastmoney:venues');
  const detail = eastmoneyDetailProvider();
  try {
    ctx.effect(() => ctx.invest.provideDetail(detail), 'eastmoney:detail');
  } catch (error) {
    console.warn(`[dsh-invest-provider-eastmoney] 详情 provider 注册失败:${error instanceof Error ? error.message : String(error)}`);
  }
}
