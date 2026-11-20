/**
 * host 半入口:发现页卡片的**权威状态**在这里(布局 SQLite、期望目录、三条动作、一条
 * 控制 dataset、一次性写路由)。
 *
 * 四件事按「缺了会怎样」分档,全部动态注入:
 *
 * · `ctx.investHomeCards` —— 其它 host 插件(数据源插件)用它注册卡片元数据;缺了只少
 *   卡片,首页仍然是可用的默认布局;
 * · `ctx.invest` —— 布局作为 `dsh-invest-home:layout` 控制 dataset 推给页面;
 * · `webServer` —— `PUT /layout`(UI 保存)与诊断面;
 * · `investActions` —— agent 的 `home.cards.list/set/reset`。
 *
 * 缺任何一条都只 warn,不让插件 pending:首页的表现全在浏览器半,host 接线少一条的
 * 后果是「少一个能力」,绝不能是「整页起不来」。`ctx.effect` 保住卸载时的清理(DB 关闭、
 * 注册表释放);dataset/路由/动作的 disposer 由各自的注入 fiber 持有。
 *
 * @module dsh-invest-home
 */
export type { HomeCardRegistration, HomeCardSeed, HomeCardTarget, HomeCardView, LayoutRow, } from './shared/cards.js';
export type { CreateHomeCardRegistryOptions, HomeCardRegistry } from './host/catalog.js';
export type { CreateHomeCardsServiceOptions, HomeLayoutPatch, HomeLayoutSnapshot, InvestHomeCardsService, } from './host/registry.js';
/** 插件名(宿主 loader 诊断用;健康面与路由前缀都以它为准)。 */
export declare const name = "dsh-invest-home";
/** 注入回调拿到的窄面:cordis 的 `ctx.inject(deps, cb)` 只给 `get`。 */
interface InjectedCtx {
    get(name: string): unknown;
}
/** host 半的 ctx 最小切面(与其它 host 半同形:三条服务接缝都可缺席)。 */
export interface HostCtx {
    effect(fn: () => (() => void) | void, label?: string): void;
    /** cordis 内建日志服务;缺席时退回 console。 */
    logger?: unknown;
    /** 提供本插件的服务;cordis 会对重复提供抛错,所以调用方必须兜住。 */
    provide?(name: string, value: unknown): unknown;
    /** 动态注入:依赖到位才执行回调,依赖缺席不会让插件 pending。 */
    inject?(deps: readonly string[], fn: (injected: InjectedCtx) => (() => void) | void): {
        dispose?: () => void;
    } | void;
    /** 同步采样一个已就绪的服务(只用来提前拿 `invest.homeDir`)。 */
    get?(name: string): unknown;
}
/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export declare function apply(ctx: HostCtx): void;
