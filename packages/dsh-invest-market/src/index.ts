/**
 * host 半入口(最小):行情页没有自己的数据、路由或凭据。
 *
 * 页面数据全部来自 `ctx.invest.data` 的 dataset 推送(新浪 / 腾讯 / 东财 provider),
 * 所以 host 半只承载生命周期,保证卸载时清干净。注册浏览器半的证据在
 * `dsh.client` 清单里,不在这里。
 *
 * @module dsh-invest-market
 */

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-market';

/** host 半的 ctx 最小切面。 */
export interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: HostCtx): void {
  ctx.effect(() => () => {
    /* 没有宿主侧注册;保留 effect 的形状,卸载时什么都不用做。 */
  }, 'dsh-invest-market: lifecycle');
}
