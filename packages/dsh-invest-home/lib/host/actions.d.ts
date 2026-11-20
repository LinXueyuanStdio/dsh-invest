/**
 * 宿主动作:`home.cards.list` / `home.cards.set` / `home.cards.reset`。
 *
 * 卡片调整做成**宿主动作**而不是客户端动作:布局权威在宿主的 SQLite 里,agent 不该
 * 为了改一次顺序就要求页面在场。三条动作注册进核心的 `investActions` 注册表,由唯一的
 * `invest_action` 工具在运行期发现 —— 不另加工具。
 *
 * 这一层刻意薄:参数解析(把 wire 上的任意 JSON 收窄成 {@link HomeLayoutPatch})、
 * 结果投影、失败码翻译。**完整排列、CAS、补行**都在服务层,这里不重算一遍 —— 两份判断
 * 迟早会给出两个答案。
 *
 * ## 失败码
 *
 * · `bad-args`:参数形状不对,或服务说 `order` 不是当前目录的完整排列;
 * · `stale-revision`:别处刚写过,`revision` 带上撞见的值,agent 重读后重做;
 * · `storage-unavailable`:其余读写失败(库打不开/磁盘/锁/已释放)。路由层按它回 503。
 *   核心的 `ActionErrorCode` 是封闭集合,没有这个码,所以工具层会把它折成
 *   `script-error` —— 与 Spec §11.5 给 agent 的说法一致(「DB 写失败,不要重试」)。
 *
 * @module dsh-invest-home/host/actions
 */
import type { ActionRegistry } from 'dsh-invest';
import type { HomeCardView } from '../shared/cards.ts';
import type { HomeLayoutPatch, InvestHomeCardsService } from './registry.ts';
/** 一次读/写之后交给 agent 的清单。`surface` 永远是 `unknown`:宿主不知道客户端选了哪个发现面。 */
export interface HomeCardsActionView {
    readonly revision: number;
    readonly status: 'ready' | 'unavailable';
    readonly persisted: boolean;
    /** 宿主不知道客户端选了哪个发现面 —— 明说不假装知道。 */
    readonly surface: 'unknown';
    /** joined 视图(布局行 + 目录 + 可用性)。禁用的卡也在里面,agent 能重新打开。 */
    readonly views: readonly HomeCardView[];
}
/**
 * 把 wire 上的任意值收窄成一份布局补丁 —— agent 与 HTTP 写路由共用这一份判断。
 *
 * `order` 与 `cards` 都可省略:`{}` / `cards: {}` 这种**空写**由服务层识别为「没有变化」
 * 并返回当前快照(不涨 revision),而 `baseRevision` 过期时仍是 `stale-revision`。
 * 这里只判形状,不判「值不值得写」。
 * @param value - 参数原样(来自工具或请求体)。
 * @returns 已收窄的补丁。
 * @throws 带 `code: 'bad-args'` 的错误。
 */
export declare function layoutPatchOf(value: unknown): HomeLayoutPatch;
/**
 * reset 的参数:只关心可选的 `baseRevision`;省略等于无条件重置。
 *
 * 与 {@link layoutPatchOf} 一起给 HTTP 写路由复用 —— 「baseRevision 长什么样」只有
 * 一份判断,动作与路由才不会对同一个值给出两个答案。
 * @param value - 参数原样。
 * @returns 收窄后的参数。
 * @throws 带 `code: 'bad-args'` 的错误。
 */
export declare function layoutResetArgsOf(value: unknown): {
    readonly baseRevision?: number;
};
/**
 * 把三条卡片动作注册进宿主动作注册表。
 * @param registry - 核心的 `investActions` 注册表。
 * @param service - 宿主卡片服务(DB + 目录 + 通知)。
 * @returns 幂等撤销函数:撤销时三条一起摘掉,不动别人注册的动作。
 */
export declare function registerHomeCardActions(registry: ActionRegistry, service: InvestHomeCardsService): () => void;
