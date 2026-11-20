/**
 * 宿主侧的卡片注册表:把**期望目录**(seed)与插件注册合并成 joined 视图,并在每次读取
 * 时按当前 dataset 注册表现算可用性。
 *
 * 三条纪律与核心的 `createRegistry` 同源,但这里不接受「用注册删掉 seed」:
 *
 * 1. seed 是默认布局与占位的种子,注册只**覆盖元数据**并让 `available` 变真;
 * 2. 同 id 重复注册抛错,不做静默覆盖;
 * 3. disposer 只在「现在挂着的还是我这一项」时才删 —— 否则 A 的清理会删掉 B 后来
 *    注册的同 id 卡片(HMR / 重装时序里必现)。
 *
 * `available` 不缓存:插件卸载后下一次 `views()` 就该回到占位,不需要谁去失效。
 *
 * @module dsh-invest-home/host/catalog
 */
import type { DatasetInfo } from 'dsh-invest';
import type { HomeCardRegistration, HomeCardSeed, HomeCardView, LayoutRow } from '../shared/cards.ts';
/** 造注册表的选项。 */
export interface CreateHomeCardRegistryOptions {
    /** 期望目录;缺省 {@link HOME_CARD_SEED}。测试与将来的多套目录可覆盖。 */
    readonly seed?: readonly HomeCardSeed[];
    /** 订阅者抛错的诊断出口;缺省静默(不写 `console`)。 */
    readonly warn?: (message: string) => void;
}
/** 宿主卡片注册表。`views()` 与 `defaults()` 都是纯查询,不改变状态。 */
export interface HomeCardRegistry {
    /**
     * 注册一张卡的宿主元数据。
     * @param card - 卡片元数据。
     * @returns 撤销函数;**幂等**,且只在「现在挂着的还是这一项」时才删。
     */
    register(card: HomeCardRegistration): () => void;
    /**
     * 把布局行拼成 joined 视图,顺序与布局行一致。
     *
     * 目录里没有的布局 id(插件已卸载)跳过,但仍占一个 `position` 下标;
     * 不在布局里的卡片不出现 —— 补默认行是布局读路径的职责,不是这里的。
     * @param layout - 当前布局行。
     * @param datasets - 核心此刻已注册的 dataset 投影。
     * @returns 按布局顺序排列的视图。
     */
    views(layout: readonly LayoutRow[], datasets: readonly DatasetInfo[]): readonly HomeCardView[];
    /** 默认布局行:seed 顺序 + 新注册 id(注册顺序追加)。 */
    defaults(): readonly LayoutRow[];
    /** 订阅注册表变化;返回退订函数。 */
    subscribe(listener: () => void): () => void;
    /** 释放全部注册与订阅;之后不再接受注册。可重复调用。 */
    dispose(): void;
}
/**
 * 造一个宿主卡片注册表。
 * @param options - 期望目录与诊断出口。
 * @returns 注册表。
 */
export declare function createHomeCardRegistry(options?: CreateHomeCardRegistryOptions): HomeCardRegistry;
