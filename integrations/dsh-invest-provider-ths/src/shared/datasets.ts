/**
 * `ths:hot-list` 的身份、参数与载荷契约（纯常量与类型）。
 *
 * 载荷形状是**卡片与 provider 之间的稳定契约**：不直接透传上游的 `rate` /
 * `rise_and_fall` 这类压缩字段名，上游改含义时只该坏这一层。
 *
 * @module dsh-invest-provider-ths/shared/datasets
 */

/** dataset id（`<plugin>:<local>`）。 */
export const HOT_LIST_DATASET = 'ths:hot-list';

/** 榜单端点；`type` 是 hour / day。 */
export const HOT_LIST_URL = 'https://dq.10jqka.com.cn/fuyao/hot_list_data/out/hot_list/v1/stock';

/** 出站 UA（上游对没有 UA 的请求更容易风控）。 */
export const USER_AGENT = 'dsh-invest-provider-ths/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 最少一行；更小的 `limit` 夹到这里。 */
export const DATASET_LIMIT_MIN = 1;

/** 最多 100 行（上游一次就回这么多，再多的榜单卡片也读不完）。 */
export const DATASET_LIMIT_MAX = 100;

/** 榜单的轮询下限；与核心 5s 地板一致。 */
export const DATASET_MIN_INTERVAL_MS = 5000;

/** 榜单的一行。 */
export interface HotListRow {
  /** 6 位代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 人气排名（上游 `order`，1 起）。 */
  readonly rank: number;
  /** 人气值（上游 `rate` 是字符串小数）。 */
  readonly heat?: number;
  /** 当日涨跌幅（百分数）。 */
  readonly changePct?: number;
  /** 排名变化（正数=上升）。 */
  readonly rankChange?: number;
  /** 题材归因标题（没归因时省略）。 */
  readonly reason?: string;
  /** 概念标签。 */
  readonly concepts?: readonly string[];
  /** 连板/人气标签（如「3天2板」「持续上榜」）。 */
  readonly tag?: string;
  /** 交易所：`sh` / `sz`（上游 market 17/33）。 */
  readonly market?: 'sh' | 'sz';
}
