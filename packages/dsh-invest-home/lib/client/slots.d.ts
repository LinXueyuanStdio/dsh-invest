/**
 * 席位的读取面与声明。
 *
 * 首页是**自己**画页面的(tablist、发现面、卡片容器),不经过宿主的 Slot 渲染器;
 * 但「谁能往这些位置里加东西」仍然走宿主的席位系统 —— 下游插件注册的是**席位条目**,
 * 首页读的是**席位账本**。三处读取(tab / 发现面 / 卡片)共享同一条优先级规则:
 * 同一个位置取 `options.priority` 最小的一条,相同 priority 取先注册的。
 *
 * ⚠️ 宿主的席位核心要求**先声明后注册**(未声明的席位 `register` 会抛)。首页的
 * 页面不是宿主画的席位,所以声明挂在 `shell.overlay` 的一个空条目上:那个条目
 * 什么都不画,只把子席位写进它的 `children` 表。这样做的好处是不新增宿主席位、
 * 也不需要核心为首页改任何东西。
 *
 * @module dsh-invest-home/client/slots
 */
import type { ComponentType } from 'react';
import type { InvestHomeTabProps } from './tab.js';
/** 首页渲染一个 tab 需要的最小形状(都从席位条目的 options 里读)。 */
export interface HomeTab {
    readonly id: string;
    readonly title: string;
    readonly order: number;
    readonly component: ComponentType<InvestHomeTabProps>;
}
/**
 * 发现面席位投影:single slot 里当前生效的那一个。
 *
 * props 由使用方给出(`readSurface<DiscoverSurfaceProps>(entries)`):默认容器与
 * 下游替换面各有自己的 props 契约,首页不替它们定义。
 */
export interface HomeSurface<P = unknown> {
    readonly id: string;
    readonly component: ComponentType<P>;
}
/**
 * 读一个席位的账本。失败开放:宿主没有 `entries` / 抛错时返回空数组。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @returns 原始条目。
 */
export declare function readEntries(slots: {
    entries?(name: string): unknown;
} | undefined, name: string): readonly unknown[];
/**
 * 把席位条目投影成 tab。
 *
 * 同 id 取 priority 最小的一条(缺省/非法按 0;相同 priority 取先注册),再按
 * `order` 稳定排序 —— order 相同的两项保留该 id 首次注册的位置。
 * @param entries - 席位账本。
 * @returns tab 列表。
 */
export declare function readTabs(entries: readonly unknown[]): readonly HomeTab[];
/**
 * 读 single slot 席位(发现面):所有条目互相遮蔽,priority 最低的那条生效。
 * @param entries - 席位账本。
 * @returns 生效的条目;账本为空(或全读不出来)时 `undefined`。
 */
export declare function readSurface<P = unknown>(entries: readonly unknown[]): HomeSurface<P> | undefined;
/**
 * 读 list slot 席位(卡片 / 卡片详情):每个 id 取 priority 最低的组件。
 * @param entries - 席位账本。
 * @returns id → 组件;账本为空时是空 Map。
 */
export declare function readComponents(entries: readonly unknown[]): ReadonlyMap<string, ComponentType>;
/**
 * 订阅某个席位的账本。插件可能在首页挂载**之后**才注册 tab,所以必须跟随变化;
 * 旧宿主没有 `subscribe` 时退化为「读一次」而不是不显示。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @returns 当前条目。
 */
export declare function useSlotEntries(slots: {
    entries?(name: string): unknown;
    subscribe?(name: string, listener: () => void): () => void;
} | undefined, name: string): readonly unknown[];
/**
 * 账本里已经坐着这个 id 吗(二次挂载守卫)。
 *
 * 与核心同一条理由:client-plugin runner 会为每一次注册强制分配新的 shadowing
 * priority,席位自带的同 id 去重跨两次挂载不触发。失败开放 —— 探测失误最多让
 * 条目重复注册,不该让本该注册的不注册。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @param id - 条目的 id。
 * @returns 已经在账本里时为 true。
 */
export declare function entrySeated(slots: {
    entries?(name: string): unknown;
} | undefined, name: string, id: string): boolean;
