/**
 * 宿主半入口:把腾讯 A 股 / 指数行情注册进核心的微内核。
 *
 * 两个面:
 *  · `ctx.invest`    —— 公开 K 线 venue(图表 / 自选 / 标的目录)
 *  · `lake 切面` —— 日线历史采集驱动
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识腾讯;缺了这个包,图表里就没有 `TENCENT.HOST`,湖里也没有
 * `tencent/stock` 这一格。
 *
 * @module dsh-invest-provider-tencent-finance
 */

import type { InvestHostCtx } from 'dsh-invest';
import { tencentManifests } from './shared/manifest.ts';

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
  registerVenueEffect(ctx, 'tencent:venues', () => ctx.invest.provideVenues(tencentManifests()));

}
