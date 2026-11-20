/**
 * 各 dataset 的订阅参数。
 *
 * 对象必须在模块级固定：每次渲染新建一个字面量会让 `useDataset` 认为参数变了，
 * 于是反复重订阅 —— 表现是「行情一直在闪」。
 *
 * 参数值本身来自各 provider 的 `params` 契约（`limit` 是行数）。
 *
 * @module dsh-invest-market/client/dataset-params
 */

/** 成交额：要 5 个交易日做柱形。 */
export const TURNOVER_PARAMS = Object.freeze({ limit: 5 });

/** 四张个股榜：每张 5 行。 */
export const MOVERS_PARAMS = Object.freeze({ limit: 5 });

/** 两组板块热点：每组 5 行。 */
export const HOTSPOTS_PARAMS = Object.freeze({ limit: 5 });

/** 要闻：10 条（第一条做导语，其余单行）。 */
export const HEADLINES_PARAMS = Object.freeze({ limit: 10 });

/** 快讯：10 条时间轴。 */
export const FLASH_PARAMS = Object.freeze({ limit: 10 });
