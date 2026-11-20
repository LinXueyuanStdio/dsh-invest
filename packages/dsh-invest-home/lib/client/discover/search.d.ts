/**
 * 标的搜索的**非界面**部分:结果/provider 协议、provider 注册表,以及内置的目录
 * provider(wire 映射)。
 *
 * ## 为什么 provider 是注册表而不是直接调目录
 *
 * 首页只认识「一个能按关键词查标的的来源」。默认来源是核心的目录索引
 * (`GET /dsh-invest/catalog/search`),但社区源(viben)可以注册自己的来源覆盖它 ——
 * 用更小的 `order`。浮层永远只用一个来源(第一个),不合并结果:两份来源的行 id
 * 语义不同,合并会让「打开哪一只」变成猜测。
 *
 * ## 一次性查询
 *
 * 目录索引进度由 `warming` 回答,但搜索本身**不是**推送面:一次输入一次请求。
 * 轮询会把「标的库正在准备」变成后台刷接口,那属于发现面的职责,不是这里。
 *
 * @module dsh-invest-home/client/discover/search
 */
import type { ReactNode } from 'react';
/** 一条可打开的搜索结果。 */
export interface HomeSearchResult {
    /** 结果 id(同一浮层内唯一;不等于标的 id)。 */
    readonly id: string;
    /** 主标题(代码或名称)。 */
    readonly title: string;
    /** 副标题(代码、来源、市场);缺席时不画。 */
    readonly subtitle?: string;
    /** 行首图标(可缺席)。 */
    readonly icon?: ReactNode;
    /** 打不开的结果(例如没有标的详情面),仍展示但不可选。 */
    readonly disabled?: boolean;
    /** 打开这一条;`disabled` 时实现方自己返回。 */
    open(): void;
}
/**
 * 一个搜索来源。
 *
 * `label()` 写成函数才会跟随语言;`search` 必须响应 `AbortSignal`(浮层在新查询
 * 到来时取消旧查询)。抛出的错误若带 `code: 'warming'`,浮层画「标的库正在准备」
 * 而不是失败态。
 */
export interface InvestHomeSearchProvider {
    /** 稳定 id(重复注册会被拒绝)。 */
    readonly id: string;
    /** 小的先赢;缺席按 0;平手保持注册顺序。 */
    readonly order?: number;
    /** 提供方名字(空态/诊断)。写成函数才会跟随语言。 */
    label(): string;
    /** 查询;必须响应 `AbortSignal`。 */
    search(query: string, signal: AbortSignal): Promise<readonly HomeSearchResult[]>;
}
/** 搜索来源注册表:`ctx.investHome.registerSearch` 的运行时实现。 */
export interface InvestHomeSearchHub {
    /** 注册来源;返回幂等 disposer。重复 id 抛错。 */
    register(provider: InvestHomeSearchProvider): () => void;
    /** 当前生效的来源(order 最小,平手取先注册的那条)。 */
    active(): InvestHomeSearchProvider | undefined;
    /** 监听来源变化(迟到/撤销/替换时头部要换源)。 */
    subscribe(listener: () => void): () => void;
}
/** 标的库还没准备好。浮层据此画 warming 态,而不是失败态。 */
export type SearchUnavailableCode = 'warming';
/** 一个可被浮层识别的「标的库正在准备」。 */
export declare class SearchUnavailable extends Error {
    readonly code: SearchUnavailableCode;
    /**
     * @param code - 目前只有 `warming`。
     * @param message - 诊断文案(不直接上界面)。
     */
    constructor(code?: SearchUnavailableCode, message?: string);
}
/** 目录来源的 id。 */
export declare const CATALOG_SEARCH_PROVIDER_ID = "catalog";
/** 一次目录搜索的行数(与契约固定值一致)。 */
export declare const CATALOG_SEARCH_LIMIT = 20;
/**
 * 首页注册默认目录来源时用的 order。
 *
 * 比任何正常来源都大:下游注册一条(order 缺席 = 0)就能整条替换,不用知道首页的
 * 内部常数;它只在「没有别人」时兜底。
 */
export declare const DEFAULT_SEARCH_ORDER = 1000;
/**
 * 造搜索来源注册表。
 *
 * 只留一个生效来源(最小的 order);同 id 重复注册抛错(与账号协议同一套幂等
 * 语义:disposer 只撤自己那一条)。
 * @returns 注册表。
 */
export declare function createSearchHub(): InvestHomeSearchHub;
/** 目录 provider 的构造参数。 */
export interface CatalogSearchProviderOptions {
    /** 注入的 `fetch`(测试用);缺席时用 `globalThis.fetch`。 */
    readonly fetch?: typeof fetch;
    /**
     * 打开标的详情(核心的 `instrumentDetail.open` 封装到这里)。
     *
     * 缺席 = 当前部署没有标的详情面:结果全部 `disabled`,点了也不该假装能打开。
     */
    readonly openInstrument?: (instrumentId: string, template?: string) => boolean;
}
/**
 * 造内置的目录来源。
 * @param options - `fetch` 与详情面。
 * @returns 一个 `search` 打一次 `GET /dsh-invest/catalog/search` 的来源。
 */
export declare function createCatalogSearchProvider(options?: CatalogSearchProviderOptions): InvestHomeSearchProvider;
/**
 * 把首页的默认目录来源注册进 hub(兜底 order)。
 * @param hub - 注册表。
 * @param options - `fetch` 与详情面。
 * @returns 撤销函数。
 */
export declare function registerCatalogSearch(hub: InvestHomeSearchHub, options?: CatalogSearchProviderOptions): () => void;
