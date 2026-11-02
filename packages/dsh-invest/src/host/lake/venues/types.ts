/**
 * venue 驱动契约：交易所协议的唯一落点。
 *
 * 核心、同步器、控制面都不出现任何交易所字段名（`klines` / `exchangeInfo` / …）。
 * 新增一个交易所 = 新增一个实现 + 一次注册。
 *
 * 一个驱动同时承载两件事：OHLCV 走 `bars`，资金费走可选的 `funding`。资金费不是
 * bar（装不进 `Bar` 的列），也不该另开一张注册表 —— 同一个 `(venue, marketType)`
 * 只能有一个所有者。
 *
 * @module dsh-invest/host/lake/venues/types
 */

import type { InstrumentFile } from '../instrument.ts';
import type { Bar, DataKind, Timeframe } from '../types.ts';

/** 一次取数请求（归一化）。 */
export interface BarRequest {
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly kind: DataKind;
  readonly tf: Timeframe;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
}

/** 一页 bar。 */
export interface BarPage {
  readonly records: readonly Bar[];
  readonly nextFrom?: number;
}

/** 错误分类。 */
export type VenueErrorKind = {
  readonly kind: 'rate-limit' | 'transient' | 'fatal';
  readonly retryAfterMs?: number;
};

/** 一条资金费记录；`eventTime` 是结算时刻，也是去重/排序键。 */
export interface FundingRecord {
  readonly eventTime: number;
  readonly fundingRate: number;
  /** 记录里带了就用它；否则回放时用帧 mark。 */
  readonly markPrice?: number;
}

/** funding 序列的逻辑键：湖的 `SeriesKey` 在 `fundingRate` 上的投影。 */
export interface FundingSeriesKey {
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
}

/** 一页资金费。 */
export interface FundingPage {
  readonly records: readonly FundingRecord[];
  readonly nextFrom?: number;
}

/** funding 取数驱动；不是每个市场都有（spot 没有资金费）。 */
export interface FundingSource {
  readonly id: string;
  readonly marketTypes: readonly string[];
  fetchFunding(request: {
    readonly key: FundingSeriesKey;
    readonly from: number;
    readonly to: number;
    readonly limit: number;
  }): Promise<FundingPage>;
  classifyError(error: unknown): VenueErrorKind;
}

/** 一个交易所（一个 marketType 集合）的 K 线驱动。 */
export interface BarSource {
  readonly id: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly limits: {
    readonly weightPerMinute: number;
    cost(request: BarRequest): number;
  };
  listInstruments(): Promise<readonly InstrumentFile[]>;
  fetchBars(request: BarRequest): Promise<BarPage>;
  classifyError(error: unknown): VenueErrorKind;
}

/**
 * 一个交易所（一个 marketType 集合）的驱动。
 *
 * `bars` 必需，`funding` 只有永续市场才有；`kinds` 描述 bar 覆盖的行情族，留在外层
 * 是因为同步器的过滤发生在拿到 bar 之前。
 */
export interface VenueDriver {
  readonly id: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly bars: BarSource;
  readonly funding?: FundingSource;
}
