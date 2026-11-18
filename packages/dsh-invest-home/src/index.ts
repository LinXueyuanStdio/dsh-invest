/**
 * host 半入口(最小):首页的**全部**表现为浏览器半。
 *
 * 首页自己不取数:头像/登录、tab 内容都由下游插件(例如
 * `dsh-invest-provider-viben`)注入。所以 host 半不注册路由、不碰凭据、不写文件,
 * 只保留一个「卸载时清干净」的生命周期形状 —— 后面真要在 host 侧加东西时不必
 * 改生命周期。
 *
 * @module dsh-invest-home
 */

/*
 * 卡片的宿主契约面只以**类型**导出:下游插件写
 * `import type { HomeCardRegistration } from 'dsh-invest-home'`,产物里不会因此多出
 * 首页的任何运行期代码。注册表工厂不从这里导出 —— 它是 home 自己的 host 半实现,
 * 由 `apply` 持有;插件只能通过 `ctx.investHomeCards.register` 注册。
 */
export type {
  HomeCardRegistration,
  HomeCardSeed,
  HomeCardTarget,
  HomeCardView,
  LayoutRow,
} from './shared/cards.ts';
export type { CreateHomeCardRegistryOptions, HomeCardRegistry } from './host/catalog.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-home';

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
    /* 目前 host 半没有需要撤销的注册 */
  }, 'dsh-invest-home: lifecycle');
}
