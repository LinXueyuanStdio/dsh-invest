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
  /** 实现族；ccxt 的交易所共用一个实现，paper id 需要它来对齐命名。 */
  readonly implementation?: string;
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
  /** 实现族；ccxt 的交易所共用一个实现，paper id 需要它来对齐命名。 */
  readonly implementation?: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  /**
   * 日线市场的有效日历。湖的覆盖判定用它把周末/整日休市标成 `closed`；
   * 不提供时按 24×7 处理，日线数据在周末会被误判成 `missing` 并无限重取。
   */
  readonly calendar?: MarketCalendar;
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
  /** 实现族；ccxt 的交易所共用一个实现，paper id 需要它来对齐命名。 */
  readonly implementation?: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly bars: BarSource;
  readonly funding?: FundingSource;
}

/** 一个交易时段的当地钟面；`close` 可以是 `24:00`（收在当天最后一刻）。 */
export interface MarketSession {
  readonly open: string;
  readonly close: string;
}

/**
 * 市场日历：只做「时段 + 整天休市」，不做完整交易日历引擎。
 *
 * 半日市、临时休市由日历文件覆盖；**周末也必须列进 `holidays`** —— 这里没有
 * 「周六周日不开门」的隐含规则，只有这一份数据说了算。
 */
export interface MarketCalendar {
  readonly timezone: string;
  readonly sessions: readonly MarketSession[];
  readonly holidays: readonly string[];
}

/**
 * provider 可选提供的市场元数据；缺的由市场层一次补齐。
 *
 * 与 spec §5 的 `Market` 分开，是因为这里是「可以没有」的那一半。
 */
export interface MarketMeta {
  readonly label?: string;
  readonly timeframes?: readonly Timeframe[];
  readonly calendar?: MarketCalendar;
  /**
   * 可选的成交量查询；`rank` selector 与 `/lake/symbols?order=volume` 共用。
   *
   * 没有它的市场按目录/symbol 顺序回退（响应里的 `order` 会如实说实际口径）。
   */
  readonly volumeOf?: (symbol: string) => Promise<number | undefined>;
}

/**
 * 归一化一个市场所需的驱动形状。
 *
 * 不叫 `VenueDriver`：文件里那个是注册表的外壳（`bars` 在 `.bars` 上），两者同名
 * 只会让人以为注册表里的驱动能直接喂给市场层。
 */
export type MarketDriver = BarSource & Partial<MarketMeta>;
