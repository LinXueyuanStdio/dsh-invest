/**
 * 卡片服务:宿主侧读/写布局的**唯一**入口。
 *
 * 它把三份东西拼成一条判据:布局行(DB,有序)、卡片目录(注册表,带可用性)、以及
 * 两者 join 出来的视图。上层(动作、HTTP 路由、控制 dataset)只认这一层,不再各自
 * 去读 DB 或调注册表 —— 否则「补上缺行」「写前校验」「通知订阅者」三件事会各写一遍,
 * 而它们漏一处的表现都很隐蔽(新注册的卡不出现 / 拖一下丢一张卡 / 别的页面不刷新)。
 *
 * 三条语义由这里守:
 *
 * 1. **读是投影,不是隐式保存。** `readLayout` 把目录里缺的行(新注册的卡、从没落库过
 *    的 seed)补在末尾,但不写库;所以升级插件后不需要用户点一次「重置」才看得到新卡。
 * 2. **写只收目录的完整排列。** `order` 必须把**目录/默认行**(seed + 注册,含禁用的)
 *    各列一次;少一个、重复一个、未知 id 都是 {@link BadLayoutArgsError} —— 合并式写入
 *    会把「客户端只见过一半卡片」变成删卡。库里残留的已卸载插件行**不要求**出现在
 *    `order` 里(界面只拿得到 catalog),没提到的按原相对顺序补在末尾,永远不丢;
 *    `cards` 的键只认目录 id,给残留行打补丁是 `bad-args`。
 * 3. **冲突归 DB。** `baseRevision` 过期一律让 DB 的 `stale-revision` 原样上来,服务
 *    不重试、不合并不覆盖:那是「别的页面刚保存过」的唯一信号。
 * 4. **空写不涨 revision。** 没给 `order` 且补丁一行都没改到(`{}`、`cards: {}`、只带
 *    `baseRevision`)时返回当前快照;冲突检查照做,过期仍是 `stale-revision`。
 *
 * @module dsh-invest-home/host/registry
 */
import type { DatasetInfo } from 'dsh-invest';
import type { HomeCardRegistration, HomeCardView, LayoutRow } from '../shared/cards.js';
import type { HomeCardRegistry } from './catalog.js';
import { type LayoutDb } from './layout-db.js';
/** 一次布局读/写的结果:行是权威顺序,视图是 join 出来的渲染数据。 */
export interface HomeLayoutSnapshot {
    readonly revision: number;
    /** DB 里真有那一行时为真;`false` 表示这是补出来的默认视图,还没保存过。 */
    readonly persisted: boolean;
    readonly status: 'ready' | 'unavailable';
    /** 完整、有序的行列表(含已卸载插件残留的 id)。 */
    readonly cards: readonly LayoutRow[];
    /** 与 `cards` 顺序一致的视图;目录里没有的 id 跳过但占位。 */
    readonly catalog: readonly HomeCardView[];
    /** 不可用的原因(只在 `status: 'unavailable'` 时出现;诊断用,不进界面文案)。 */
    readonly detail?: string;
}
/** 一次布局修改。三项都可省略:没有 `order` 就保留当前顺序,没有 `cards` 就只改顺序。 */
export interface HomeLayoutPatch {
    /** 读到的 revision;不给表示无条件提交(仍会自增)。 */
    readonly baseRevision?: number;
    /** 目录的完整排列:seed + 注册 id 各出现一次(含禁用的)。残留行可以不列,不会丢。 */
    readonly order?: readonly string[];
    /** 按 id 打的补丁;键必须是目录 id(残留行不可打补丁)。 */
    readonly cards?: Readonly<Record<string, {
        readonly enabled?: boolean;
        readonly span?: 1 | 2;
    }>>;
}
/**
 * 宿主卡片服务。
 *
 * `subscribe` 只报**目录**变化(注册/卸载一张卡),`subscribeLayout` 报目录与布局两者
 * —— 控制 dataset 要的是后者,而只画目录的界面不必因为别人拖了一下就重算。
 */
export interface InvestHomeCardsService {
    /** 注册一张卡的宿主元数据;返回幂等撤销函数。 */
    register(card: HomeCardRegistration): () => void;
    /** 当前目录投影(默认顺序,与布局无关);同步查询,不读 DB。 */
    cards(): readonly HomeCardView[];
    /** 读当前布局;补上目录里缺的行,不写库。 */
    readLayout(): Promise<HomeLayoutSnapshot>;
    /** 应用补丁并写库;参数非法抛 `bad-args`,revision 过期抛 `stale-revision`。 */
    setLayout(input: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
    /** 写回注册表的默认行;参数非法抛 `bad-args`。 */
    resetLayout(baseRevision?: number): Promise<HomeLayoutSnapshot>;
    /** 订阅目录变化;返回退订函数。 */
    subscribe(listener: () => void): () => void;
    /** 订阅布局**与**目录变化(写成功、注册/卸载都会触发);返回退订函数。 */
    subscribeLayout(listener: () => void): () => void;
    /** 能力清单;宿主健康面与 agent 自检读它,只增不减。 */
    readonly features: readonly string[];
}
/** 造服务的选项。 */
export interface CreateHomeCardsServiceOptions {
    /** 布局存储(权威行)。 */
    readonly db: LayoutDb;
    /** 卡片注册表(目录与默认行)。 */
    readonly registry: HomeCardRegistry;
    /** 核心此刻已注册的 dataset 投影;每次读取时现取,不缓存。 */
    readonly datasets: () => readonly DatasetInfo[];
    /** 订阅者抛错的诊断出口;缺省静默(不写 `console`)。 */
    readonly warn?: (message: string) => void;
}
/** 请求参数不合法。路由/动作层按 `code` 折成 400 / `bad-args`。 */
export declare class BadLayoutArgsError extends Error {
    readonly code = "bad-args";
    constructor(message: string);
}
/**
 * 造一个卡片服务。
 * @param options - DB、注册表、dataset 投影与诊断出口。
 * @returns 服务。
 */
export declare function createHomeCardsService(options: CreateHomeCardsServiceOptions): InvestHomeCardsService;
