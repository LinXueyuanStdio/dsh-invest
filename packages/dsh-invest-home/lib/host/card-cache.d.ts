/**
 * 卡片数据快照的宿主缓存:`$DSH_HOME/invest/home/card-cache.sqlite`。
 *
 * 它不是读路径、不是调度器:只保存「上一次页面看到的那一帧」,让重新打开发现页时
 * 先有东西可画。真正的取数仍然只有 dataset 订阅一条路。
 *
 * 四条故障语义与布局库同一条纪律:
 *
 * 1. **读不造东西。** 库文件/表缺失时给空表;读路径不 `mkdir`、不建表。
 * 2. **坏库只读成不可用。** 打不开 / 坏行 / JSON 不认时给 `unavailable` + 空表,
 *    页面退回「等推送」,而不是整页起不来。单条坏行只跳过它,不连坐整张缓存。
 * 3. **写是整批事务。** 一次写回的多条条目要么全落,要么全不落;裁剪与 upsert 同一
 *    事务里完成,不会留下「新数据但旧的还没删」的中间态。
 * 4. **有界。** 条目数、单条字节、年龄三个上限都在这里守;客户端只负责把帧送来。
 *
 * @module dsh-invest-home/host/card-cache
 */
import { type CardCacheSnapshot, type CardCacheWrite } from '../shared/card-cache.js';
/** 宿主缓存面。写失败一律抛出,由路由折成 503。 */
export interface CardCacheDb {
    /** 读整表;缺表给空表,坏库给 `unavailable` + 空表。 */
    read(): Promise<CardCacheSnapshot>;
    /** 写入/覆盖一批条目;越界或非法条目抛 {@link BadCardCacheArgsError}。 */
    write(entries: readonly CardCacheWrite[]): Promise<{
        readonly written: number;
    }>;
    /** 关连接;**幂等**。之后读写抛错。 */
    dispose(): void;
}
/** 造缓存的选项。 */
export interface CreateCardCacheDbOptions {
    /** 库文件绝对路径(通常是 `$DSH_HOME/invest/home/card-cache.sqlite`)。 */
    readonly file: string;
    /** 时钟(测试注入)。 */
    readonly now?: () => number;
    /** 条目上限;缺省 {@link CARD_CACHE_MAX_ENTRIES}。 */
    readonly maxEntries?: number;
    /** 年龄上限;缺省 {@link CARD_CACHE_MAX_AGE_MS}。 */
    readonly maxAgeMs?: number;
    /** 诊断出口;缺省静默。 */
    readonly warn?: (message: string) => void;
}
/** 参数不合法;路由折成 400 / `bad-args`。 */
export declare class BadCardCacheArgsError extends Error {
    readonly code = "bad-args";
    constructor(message: string);
}
/**
 * 造一个卡片快照缓存。
 * @param options - 库路径、上限、时钟与诊断出口。
 * @returns 缓存面。
 */
export declare function createCardCacheDb(options: CreateCardCacheDbOptions): CardCacheDb;
