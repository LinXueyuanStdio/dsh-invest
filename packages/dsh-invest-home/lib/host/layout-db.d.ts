/**
 * 布局的宿主全局存储:`$DSH_HOME/invest/home/home.sqlite` 的单行表。
 *
 * 布局是一份很小的有序文档,所以整份 `cards` 走一个 JSON 列,`revision` 与
 * `updated_at` 同一行 —— 顺序、启停、跨度在一次写里原子落盘,不需要临时文件与 rename。
 *
 * 四条故障语义由这里守,上层(服务/路由)不再各自兜底:
 *
 * 1. **读不造东西**。库文件/表/行缺失时给 `revision: 0, persisted: false` 的默认视图;
 *    读路径不 `mkdir`、不建表 —— 否则「没存过」会被读成「存过一份默认布局」。
 * 2. **CAS 与写入同一事务**。`BEGIN IMMEDIATE` 先拿写锁,再读当前 revision 比对;
 *    过期回 {@link StaleLayoutRevisionError}(`code: 'stale-revision'`),不合并、不覆盖。
 * 3. **坏库只读成不可用**。打不开 / `quick_check` 失败 / 行或 JSON 形状不认,都回默认
 *    视图 + `status: 'unavailable'`,原文件与原行一个字节都不动,直到用户显式重置。
 * 4. **重置保留现场**。打不开时先把库(连同 `-wal`/`-shm`)改名 `.corrupt-<ts>`,再重建;
 *    被别的进程锁住不算坏库,不动文件,原样抛出。
 *
 * @module dsh-invest-home/host/layout-db
 */
import type { LayoutRow } from '../shared/cards.ts';
/** 一次布局快照。`persisted` 只在 DB 里真有那一行时为真。 */
export interface LayoutDbSnapshot {
    readonly revision: number;
    readonly persisted: boolean;
    readonly status: 'ready' | 'unavailable';
    /** 完整、有序的行列表;顺序就是显示顺序。缺省/损坏时是 `defaultCards()`。 */
    readonly cards: readonly LayoutRow[];
    /** 不可用的原因(诊断用,不进界面文案)。 */
    readonly detail?: string;
}
/** 一次写。不给 `baseRevision` 表示无条件提交(仍会自增 revision)。 */
export interface LayoutDbWriteInput {
    readonly baseRevision?: number;
    readonly cards: readonly LayoutRow[];
}
/** 宿主全局布局存储。写失败一律抛出,调用方(服务/路由)负责折成 HTTP/动作码。 */
export interface LayoutDb {
    /** 读快照;库/表/行缺失给默认视图,坏库给 `unavailable`。不创建任何东西。 */
    read(): Promise<LayoutDbSnapshot>;
    /** 写整份有序行列表;`baseRevision` 过期抛 {@link StaleLayoutRevisionError}。 */
    write(input: LayoutDbWriteInput): Promise<LayoutDbSnapshot>;
    /** 写回默认布局;库打不开时改名保留现场后重建,`baseRevision` 在坏库上无意义。 */
    reset(baseRevision?: number): Promise<LayoutDbSnapshot>;
    /** 成功写/重置之后通知;返回退订函数。 */
    subscribe(listener: () => void): () => void;
    /** 关连接、摘订阅;**幂等**。之后读写一律抛错,不静默丢弃。 */
    dispose(): void;
}
/** 造库的选项。 */
export interface CreateLayoutDbOptions {
    /** 库文件绝对路径(通常是 `$DSH_HOME/invest/home/home.sqlite`)。 */
    readonly file: string;
    /** 缺失/损坏时的默认布局行。每次求值,所以注册表变化后下一次读就能看到。 */
    readonly defaultCards: () => readonly LayoutRow[];
    /** 订阅者抛错的诊断出口;缺省静默(不写 `console`)。 */
    readonly warn?: (message: string) => void;
}
/** CAS 冲突。路由/动作层按 `code` 折成 409 / `stale-revision`。 */
export declare class StaleLayoutRevisionError extends Error {
    readonly code = "stale-revision";
    /** 事务里读到的当前 revision,便于调用方重读后重试或原样回报。 */
    readonly revision: number;
    constructor(revision: number);
}
/**
 * 造一个布局存储。
 * @param options - 库路径、默认行与诊断出口。
 * @returns 布局存储。
 */
export declare function createLayoutDb(options: CreateLayoutDbOptions): LayoutDb;
