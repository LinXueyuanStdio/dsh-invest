/**
 * CoinGlass 四个 dataset 的身份、参数与载荷契约。
 *
 * 上游以毫秒 UTC 的区间起点给时间，并把多数数值写成字符串；载荷统一折成数字、
 * 按时间升序的 `points`。
 *
 * @module dsh-invest-provider-coinglass/shared/datasets
 */

/** 按币种聚合的清算历史。 */
export const LIQUIDATION_DATASET = 'coinglass:liquidation-history';

/** 按币种聚合的未平仓合约开高低收。 */
export const OPEN_INTEREST_DATASET = 'coinglass:open-interest';

/** 按交易所 / 交易对的资金费率开高低收。 */
export const FUNDING_RATE_DATASET = 'coinglass:funding-rate';

/** 加密 ETF 的每日净流入与逐只 ETF 明细。 */
export const ETF_FLOWS_DATASET = 'coinglass:etf-flows';

/** 上游 `interval` 的全部取值；各套餐实际能用的最短周期更粗。 */
export const INTERVALS = [
  '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '1w',
] as const;

/** 文档里列出的一个 `interval`。 */
export type CoinglassInterval = (typeof INTERVALS)[number];

/** ETF 流量端点路径里的资产段。 */
export const ETF_ASSETS = ['bitcoin', 'ethereum', 'solana', 'xrp', 'hype'] as const;

/** ETF 流量端点支持的资产。 */
export type EtfAsset = (typeof ETF_ASSETS)[number];

/** 清算聚合缺省的交易所集合。 */
export const DEFAULT_EXCHANGES = ['Binance', 'OKX', 'Bybit'] as const;

/** 缺省周期：对全部套餐都可查。 */
export const DEFAULT_INTERVAL: CoinglassInterval = '1d';

/** 取值上下限与缺省值。 */
export interface LimitRange {
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

/** 清算历史的 `limit`。 */
export const LIQUIDATION_LIMIT: LimitRange = { min: 1, max: 1000, default: 90 };

/** 未平仓合约历史的 `limit`。 */
export const OPEN_INTEREST_LIMIT: LimitRange = { min: 1, max: 1000, default: 365 };

/** 资金费率历史的 `limit`。 */
export const FUNDING_RATE_LIMIT: LimitRange = { min: 1, max: 1000, default: 90 };

/** ETF 流量的 `days`。 */
export const ETF_DAYS: LimitRange = { min: 1, max: 365, default: 90 };

/** 历史数据的轮询下限：5 分钟。 */
export const HISTORY_MIN_INTERVAL_MS = 5 * 60 * 1000;

/** 读缓存生存期，与轮询下限同值。 */
export const HISTORY_CACHE_TTL_MS = HISTORY_MIN_INTERVAL_MS;

/** 一个清算历史点。 */
export interface LiquidationPoint {
  /** 区间起始时刻（UTC，毫秒）。 */
  readonly time: number;
  /** 区间内多头清算额（USD）。 */
  readonly longUsd: number;
  /** 区间内空头清算额（USD）。 */
  readonly shortUsd: number;
}

/** `coinglass:liquidation-history` 的载荷。 */
export interface LiquidationHistoryPayload {
  readonly coin: string;
  readonly interval: string;
  readonly exchanges: readonly string[];
  /** 按 `time` 升序（旧 → 新）。 */
  readonly points: readonly LiquidationPoint[];
}

/** 一个未平仓合约点。 */
export interface OpenInterestPoint {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** `coinglass:open-interest` 的载荷。 */
export interface OpenInterestPayload {
  readonly coin: string;
  readonly interval: string;
  readonly unit: 'usd' | 'coin';
  /** 按 `time` 升序（旧 → 新）。 */
  readonly points: readonly OpenInterestPoint[];
}

/** 一个资金费率点；数值是百分数（0.01 = 0.01%）。 */
export interface FundingRatePoint {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** `coinglass:funding-rate` 的载荷。 */
export interface FundingRatePayload {
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: string;
  /** 按 `time` 升序（旧 → 新）。 */
  readonly points: readonly FundingRatePoint[];
}

/** 一只 ETF 的当日净流入；上游缺字段时为 null。 */
export interface EtfFlowBreakdown {
  readonly ticker: string;
  readonly flowUsd: number | null;
}

/** 一个 ETF 流量日点。 */
export interface EtfFlowPoint {
  /** 当日 UTC 00:00 的毫秒时间戳。 */
  readonly time: number;
  /** 当日全部 ETF 合计净流入（USD）；负数为净流出。 */
  readonly flowUsd: number;
  /** 当日 UTC 的币价日线开盘价（USD）。 */
  readonly priceUsd: number;
  readonly etfFlows: readonly EtfFlowBreakdown[];
}

/** `coinglass:etf-flows` 的载荷。 */
export interface EtfFlowsPayload {
  readonly asset: EtfAsset;
  readonly days: number;
  /** 按 `time` 升序（旧 → 新）；只保留最近 `days` 天。 */
  readonly points: readonly EtfFlowPoint[];
}
