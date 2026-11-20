/**
 * 发现页布局的**控制面读取**与唯一写路径。
 *
 * 读只走核心的 dataset store:`dsh-invest-home:layout` 是宿主的 `control` dataset,
 * 订阅一建立就推首帧,之后每次写/注册都会推。所以页面**不** GET `/layout`、不轮询、
 * 不自己缓存 —— store 已经有 refcount、宽限与旧值,再加一套读取会让「等推送」与
 * 「自己拉一次」分叉,前端轮询迟早以第二种形态长回来。
 *
 * 一个例外必须补:store 有 1s 宽限,宽限内重新订阅**不会重放**上一帧(句柄还在,
 * 只挂新消费者)。所以订阅后先用 `peek` 补一次 store 里的旧值,再等首帧 —— 否则
 * 切走再切回发现 tab 会停在「正在同步」直到有人动布局。
 *
 * 写只有一次 `PUT /dsh-invest-home/layout`。布局是活偏好:写成功的快照由控制 dataset
 * 推回,这里把响应也收进本地状态,只是为了让「保存」在推回之前就有可渲染的结果。
 *
 * @module dsh-invest-home/client/discover/use-layout
 */
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeLayoutPatch, HomeLayoutSnapshot } from '../../host/registry.js';
/** 布局控制 dataset 的 id(宿主 `createLayoutDataset` 注册的那一条)。 */
export declare const LAYOUT_DATASET_ID = "dsh-invest-home:layout";
/** 排序/启停/跨度的写入口(宿主 routes.ts 的 `PUT /layout`)。 */
export declare const LAYOUT_ROUTE = "/dsh-invest-home/layout";
/** 恢复默认布局(宿主 routes.ts 的 `POST /reset`,与 `/layout/reset` 同一处理)。 */
export declare const RESET_ROUTE = "/dsh-invest-home/reset";
/** 发现面布局的三种数据态(与仓库其它展示面同一套取值)。 */
export type HomeLayoutStatus = 'loading' | 'ready' | 'unavailable';
/** 一帧布局状态。`snapshot` 为 `undefined` 表示还没有收到首帧。 */
export interface HomeLayoutState {
    readonly snapshot: HomeLayoutSnapshot | undefined;
    readonly status: HomeLayoutStatus;
}
/** 保存失败的结构化原因;`revision` 只在 409 时有。 */
export type HomeLayoutErrorCode = 'stale-revision' | 'bad-args' | 'storage-unavailable' | 'network' | 'bad-response' | 'unknown';
/** 保存布局失败。界面按 `code` 分支,`message` 已经是可以直接给人看的句子。 */
export declare class HomeLayoutError extends Error {
    readonly code: HomeLayoutErrorCode;
    readonly revision?: number;
    /**
     * @param code - 结构化原因。
     * @param message - 可读句子。
     * @param revision - 宿主的当前 revision(仅 409)。
     */
    constructor(code: HomeLayoutErrorCode, message: string, revision?: number);
}
/**
 * 校验一份布局快照。
 *
 * 帧载荷来自 wire,坏形状不能进渲染:校验不过就按「没收到布局」处理(保留上一帧),
 * 而不是把 `undefined.cards` 留到卡片容器里再炸。
 * @param value - wire 载荷。
 * @returns 合法快照;形状不认识时为 undefined。
 */
export declare function snapshotOf(value: unknown): HomeLayoutSnapshot | undefined;
/**
 * 保存一次布局:一次 `PUT`,把宿主的 409/400/503 折成 {@link HomeLayoutError}。
 * @param patch - 要写的补丁(只有给出的字段进 wire)。
 * @returns 写成功后的快照。
 */
export declare function saveHomeLayout(patch: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
/**
 * 恢复默认布局:一次 `POST /reset`(体内只有可选的 `baseRevision`)。
 * @param baseRevision - 读到的 revision;给出时过期仍然是 `stale-revision`。
 * @returns 写成功后的默认快照。
 */
export declare function resetHomeLayout(baseRevision?: number): Promise<HomeLayoutSnapshot>;
/** 一份布局控制面:状态 + 订阅 + 写。 */
export interface LayoutFeed {
    getState(): HomeLayoutState;
    /**
     * 订阅布局变化。第一个订阅者建立 dataset 订阅,最后一个离开时拆掉 ——
     * 没有人看布局时不该为它占一条 WS 订阅。
     */
    subscribe(listener: () => void): () => void;
    save(patch: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
    reset(baseRevision?: number): Promise<HomeLayoutSnapshot>;
}
/**
 * 造一份布局控制面(页面级共享源)。
 *
 * 首帧与之后的变更都来自同一条 dataset 订阅;`save` 成功后把响应快照收进状态,
 * 让「保存」在推送回来之前就能画出新布局。
 * @param data - 浏览器数据面。
 * @returns 控制面。
 */
export declare function createLayoutFeed(data: InvestDataApi): LayoutFeed;
/** 发现面布局的读取面:快照 + 状态 + 写。 */
export interface HomeLayoutController extends HomeLayoutState {
    save(patch: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
    reset(baseRevision?: number): Promise<HomeLayoutSnapshot>;
}
/**
 * 订阅发现页布局。
 *
 * 只在发现 tab 活跃时订阅(`active` 为假时连一条订阅都不开);回到活跃时重新订阅,
 * 控制 dataset 会再推一份当前快照,所以不需要自己补读。
 * @param options - 数据面与活跃标记。
 * @returns 快照、状态与写入口。
 */
export declare function useHomeLayout(options: {
    readonly data: InvestDataApi;
    readonly active: boolean;
}): HomeLayoutController;
/**
 * 给 `ctx.investHome.subscribeLayout` / `saveLayout` 用的共享源。
 *
 * 数据面要到 `ctx.inject(['invest'])` 才可能到位,所以先造一个空壳、稍后 `attach`。
 * `attach` 之前来的订阅会被缓存,接上数据面后立刻补订阅(否则「先 provide 服务、
 * 后注入 invest」这段窗口里的订阅者会永远收不到帧);没有数据面时 `save` 仍走一次
 * PUT(写路径不依赖 WS)。
 */
export interface LayoutHub {
    attach(data: InvestDataApi | undefined): void;
    subscribe(listener: () => void): () => void;
    save(patch: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
}
/**
 * 造一个可稍后接上数据面的布局共享源。
 * @returns 共享源。
 */
export declare function createLayoutHub(): LayoutHub;
/**
 * 形状再证 `ctx.invest.data`。
 *
 * 与其它可选服务同一条判据:核心老一点 / 精简装配时可能没有数据面,证不过就当没有,
 * 而不是让整页起不来。
 * @param value - `ctx.invest` 或它的子面。
 * @returns 合法数据面;形状不符时为 undefined。
 */
export declare function dataFaceOf(value: unknown): InvestDataApi | undefined;
