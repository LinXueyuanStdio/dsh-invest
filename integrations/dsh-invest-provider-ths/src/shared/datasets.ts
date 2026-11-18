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

/** 北向资金分钟序列（`data.hexin.cn`，同花顺的行情站点）。 */
export const NORTHBOUND_DATASET = 'ths:northbound';

/** 北向分钟端点。 */
export const NORTHBOUND_URL = 'https://data.hexin.cn/market/hsgtApi/method/dayChart/';

/** 出站 UA（上游对没有 UA 的请求更容易风控）。 */
export const USER_AGENT = 'dsh-invest-provider-ths/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 最少一行；更小的 `limit` 夹到这里。 */
export const DATASET_LIMIT_MIN = 1;

/** 最多 100 行（上游一次就回这么多，再多的榜单卡片也读不完）。 */
export const DATASET_LIMIT_MAX = 100;

/** 榜单的轮询下限；与核心 5s 地板一致。 */
export const DATASET_MIN_INTERVAL_MS = 5000;

/**
 * 一条分钟点：`09:30` + 上游给的数值。
 *
 * ⚠️ **两条通道的口径没有核实**：2026-11-18 的实测里 `hgt` 围绕 0 小幅波动（像当日
 * 净流入），`sgt` 从 364.81 起、整体在 365–400 之间（更像余额而不是当日流量）。
 * 所以载荷只透传数值，不替它们起「当日净流入」或「累计余额」的名字 —— 那要拿官方
 * 口径对一遍再说。在此之前，卡片只能按「同一通道的**相对变化**」用。
 */
export interface NorthboundPoint {
  readonly time: string;
  readonly value: number;
}

/**
 * 一条通道的分钟序列。
 *
 * `partial` 是**上游的覆盖率**，不是我们的取舍：2024-08 收紧盘中披露后，深股通
 * 只回传开盘后很短的一段（2026-11-18 实测 35 个点，沪股通 262 个）。消费者必须
 * 按各条自己的点数画，不能把两条末尾对齐。
 */
export interface NorthboundChannel {
  readonly points: readonly NorthboundPoint[];
  /** 上游给的点数少于交易日应有的分钟数。 */
  readonly partial: boolean;
}

/** 北向载荷。 */
export interface NorthboundPayload {
  readonly channels: {
    /** 沪股通。 */
    readonly hgt: NorthboundChannel;
    /** 深股通（通常 `partial`）。 */
    readonly sgt: NorthboundChannel;
  };
  /** 上游自报的分钟格点数（`time` 数组长度）。 */
  readonly slots: number;
}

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
