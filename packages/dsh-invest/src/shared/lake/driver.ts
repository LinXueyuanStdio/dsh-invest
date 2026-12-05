/**
 * 湖驱动契约：纯数据 + 函数形状，放在 shared 供 manifest 的 `lake` 切面命名。
 *
 * 这里没有文件系统、SQLite 或 HTTP 实现；生命周期与存储仍在 `host/lake`。
 *
 * @module dsh-invest/shared/lake/driver
 */

import type { Bar } from '../market/series.ts';

/** v1 的四个 OHLCV 族。 */
export const DATA_KINDS = ['trade', 'markPrice', 'indexPrice', 'premiumIndex'] as const;

/** 行情族。 */
export type DataKind = (typeof DATA_KINDS)[number];

/** 湖的周期集合（与契约层 `Resolution` 不是同一套）。 */
export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d'] as const;

/** 湖周期。 */
export type Timeframe = (typeof TIMEFRAMES)[number];

/** 周期毫秒数。 */
export const TF_MS: Readonly<Record<Timeframe, number>> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '6h': 21_600_000,
  '8h': 28_800_000,
  '12h': 43_200_000,
  '1d': 86_400_000,
};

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

/** 一条资金费记录。 */
export interface FundingRecord {
  readonly eventTime: number;
  readonly fundingRate: number;
  readonly markPrice?: number;
}

/** funding 序列的逻辑键。 */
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

/** funding 取数驱动。 */
export interface FundingSource {
  readonly id: string;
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

/** 一个交易所的 K 线驱动。 */
export interface BarSource {
  readonly id: string;
  readonly implementation?: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  /**
   * 交易日历：必填。
   *
   * 24x7 市场也要显式给一份 `{ timezone: 'UTC', sessions: [00:00–24:00] }` ——
   * 缺省成 24x7 会让「日历忘了配」和「真的 24x7」长得一样，回填与空页判定
   * 都失去依据。
   */
  readonly calendar: MarketCalendar;
  readonly limits: {
    readonly weightPerMinute: number;
    cost(request: BarRequest): number;
    /**
     * 单次请求能稳定覆盖的最大跨度。
     *
     * 缺省 90 天（见 `work.ts`）。窗口小于驱动单页能装的 bar 数时，请求数按窗口
     * 成倍增加；驱动知道自己的单页上限，就在这里声明。
     */
    readonly maxWindowMs?: number;
  };
  /**
   * 空页是否算「已核实没有数据」。
   *
   * 预测市场这类稀疏市场没有连续 bar：某天没有成交就是没有数据，空响应是**事实**，
   * 不是缺口。声明后，调度器把空窗口写成 verified-empty 台账，完成判定才可能
   * 到 done；普通 K 线市场不要开 —— 空页也可能是上游截断。
   */
  readonly emptyIsVerified?: boolean;
  /**
   * 从请求起点开始返回全部可用 bar（上游按首根截断）。
   *
   * 调度器看到「首根晚于请求起点、本次又没取满一页」时，把中间那段写成
   * verified-empty：上市前、长期停牌都属于这种情况。日线这类上游返回完整序列的
   * 驱动才可以声明；会做分页截断的驱动声明了会把缺口当成已核实。
   */
  readonly startsAtFirstBar?: boolean;
  listInstruments(): Promise<readonly InstrumentFile[]>;
  fetchBars(request: BarRequest): Promise<BarPage>;
  /**
   * 只给下载调度器用的批量读取：宽历史窗口可以走交易所归档等批量源。
   *
   * 返回 `undefined` 表示这段不适用（调度器回退 `fetchBars`）。图表/reader 的
   * 窗口不走这里：它们要的是逐点补缺，不是整段历史。
   */
  fetchBulk?(request: BarRequest): Promise<BarPage | undefined>;
  classifyError(error: unknown): VenueErrorKind;
}

/** 一个交易所的驱动：K 线必需，资金费可选。 */
export interface VenueDriver {
  readonly id: string;
  readonly implementation?: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly bars: BarSource;
  readonly funding?: FundingSource;
}

/** 一个交易时段的当地钟面。 */
export interface MarketSession {
  readonly open: string;
  readonly close: string;
}

/** 市场日历：显式列出休市日（周末也必须列）。 */
export interface MarketCalendar {
  readonly timezone: string;
  readonly sessions: readonly MarketSession[];
  readonly holidays: readonly string[];
  /** 首个交易日（`YYYY-MM-DD`）；给了之后它之前的日期一律不算开市。 */
  readonly firstDay?: string;
}

/** 24x7 市场的日历；provider 仍须在驱动与 caps 里显式引用。 */
export const ALWAYS_OPEN_CALENDAR: MarketCalendar = Object.freeze({
  timezone: 'UTC',
  sessions: Object.freeze([{ open: '00:00', close: '24:00' }]) as readonly MarketSession[],
  holidays: Object.freeze([]) as readonly string[],
});

/** provider 可选提供的市场元数据。 */
export interface MarketMeta {
  readonly label?: string;
  readonly timeframes?: readonly Timeframe[];
  readonly calendar?: MarketCalendar;
  readonly volumeOf?: (symbol: string) => Promise<number | undefined>;
}

/** 一次挂牌。 */
export interface InstrumentListing {
  readonly validFrom: number;
  readonly validTo?: number;
}

/** `instrument.json`。 */
export interface InstrumentFile {
  readonly schemaVersion: 1;
  readonly instrumentId: string;
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly status: string;
  /**
   * 展示名(交易所给的中文名/简称)。
   *
   * 湖里的其余字段只描述「怎么交易」,名字是给选择器用的:没有它时上层只能把
   * `symbol` 当描述,表现就是「列表里只有代码」。目录切面能拿到名字的驱动应当填。
   */
  readonly name?: string;
  readonly tickSize?: number;
  readonly stepSize?: number;
  readonly minQty?: number;
  readonly minNotional?: number;
  readonly pricePrecision?: number;
  readonly quantityPrecision?: number;
  /** 反向合约每张多少 USD（COIN-M）；没有它时模拟盘按 100 兜底。 */
  readonly contractSize?: number;
  readonly listedAt?: number;
  readonly listings: readonly InstrumentListing[];
  readonly adjustments?: readonly Record<string, unknown>[];
}
