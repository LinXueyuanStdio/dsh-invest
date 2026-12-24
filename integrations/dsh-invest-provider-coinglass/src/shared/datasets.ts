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

/** 通用：按 CoinGlass REST 路径直读（Hobbyist 及以上的全部端点）。 */
export const API_DATASET = 'coinglass:api';

/** 交易所排行。 */
export const EXCHANGE_RANK_DATASET = 'coinglass:exchange-rank';

/** 按币种列出各交易所的永续交易对快照。 */
export const PAIRS_MARKETS_DATASET = 'coinglass:pairs-markets';

/** 按币种清算榜。 */
export const LIQUIDATION_COINS_DATASET = 'coinglass:liquidation-coins';

/** 按交易所清算榜。 */
export const LIQUIDATION_EXCHANGES_DATASET = 'coinglass:liquidation-exchanges';

/** 按币种各交易所未平仓合约。 */
export const OPEN_INTEREST_EXCHANGES_DATASET = 'coinglass:open-interest-exchanges';

/** 多空比历史。 */
export const LONG_SHORT_RATIO_DATASET = 'coinglass:long-short-ratio';

/** 未平仓 / 成交量加权的资金费率历史。 */
export const FUNDING_RATE_WEIGHTED_DATASET = 'coinglass:funding-rate-weighted';

/** 期权最大痛点。 */
export const OPTION_MAX_PAIN_DATASET = 'coinglass:option-max-pain';

/** 期权交易所汇总。 */
export const OPTION_INFO_DATASET = 'coinglass:option-info';

/** 基差历史。 */
export const BASIS_DATASET = 'coinglass:basis';

/** CoinGlass 衍生品情绪指数（CGDI）。 */
export const CGDI_DATASET = 'coinglass:cgdi';

/** CoinGlass 衍生品风险指数（CDRI）。 */
export const CDRI_DATASET = 'coinglass:cdri';

/** Coinbase 溢价指数。 */
export const COINBASE_PREMIUM_DATASET = 'coinglass:coinbase-premium';

/** 交易所 BTC 余额榜。 */
export const EXCHANGE_BALANCE_LIST_DATASET = 'coinglass:exchange-balance-list';

/** 清算 / 交易所余额等快照的取值上限。 */
export const EXCHANGE_RANK_LIMIT: LimitRange = { min: 1, max: 500, default: 100 };
export const PAIRS_MARKETS_LIMIT: LimitRange = { min: 1, max: 300, default: 100 };
export const LIQUIDATION_COINS_LIMIT: LimitRange = { min: 1, max: 500, default: 100 };
export const LONG_SHORT_LIMIT: LimitRange = { min: 1, max: 1000, default: 30 };
export const FUNDING_RATE_WEIGHTED_LIMIT: LimitRange = { min: 1, max: 1000, default: 90 };
export const BASIS_LIMIT: LimitRange = { min: 1, max: 1000, default: 30 };
export const COINBASE_PREMIUM_LIMIT: LimitRange = { min: 1, max: 1000, default: 30 };
export const EXCHANGE_BALANCE_LIMIT: LimitRange = { min: 1, max: 500, default: 100 };

/** 清算汇总的时间窗；与 `interval` 无关。 */
export const LIQUIDATION_RANGES = ['1h', '4h', '12h', '24h'] as const;
export type LiquidationRange = (typeof LIQUIDATION_RANGES)[number];

/** 多空比的三种口径。 */
export const LONG_SHORT_KINDS = ['global-account', 'top-account', 'top-position'] as const;
export type LongShortKind = (typeof LONG_SHORT_KINDS)[number];

/** 加权资金费率的两种权重。 */
export const FUNDING_RATE_WEIGHTS = ['oi', 'volume'] as const;
export type FundingRateWeight = (typeof FUNDING_RATE_WEIGHTS)[number];

/** 一个交易所排行行。 */
export interface ExchangeRankRow {
  readonly exchange: string;
  readonly openInterestUsd?: number;
  readonly volumeUsd?: number;
  readonly liquidationUsd24h?: number;
}

/** `coinglass:exchange-rank` 的载荷。 */
export interface ExchangeRankPayload {
  readonly rows: readonly ExchangeRankRow[];
}

/** 一个永续交易对快照。 */
export interface FuturesPairRow {
  readonly exchange: string;
  /** 交易所原生的交易对写法，例如 `BTCUSDT`。 */
  readonly instrumentId: string;
  readonly symbol: string;
  readonly price: number;
  readonly priceChangePct24h: number;
  readonly volumeUsd: number;
  readonly longVolumeUsd: number;
  readonly shortVolumeUsd: number;
  readonly openInterestUsd: number;
  readonly openInterestQuantity: number;
  readonly openInterestChangePct24h?: number;
  readonly fundingRate?: number;
  readonly nextFundingTime?: number;
  readonly longLiquidationUsd24h?: number;
  readonly shortLiquidationUsd24h?: number;
  readonly openInterestVolumeRatio: number;
}

/** `coinglass:pairs-markets` 的载荷。 */
export interface FuturesPairsPayload {
  readonly coin: string;
  readonly rows: readonly FuturesPairRow[];
}

/** 一个币种的清算汇总。 */
export interface LiquidationCoinRow {
  readonly symbol: string;
  readonly liquidationUsd24h: number;
  readonly longLiquidationUsd24h: number;
  readonly shortLiquidationUsd24h: number;
  readonly liquidationUsd12h?: number;
  readonly liquidationUsd4h?: number;
  readonly liquidationUsd1h?: number;
}

/** `coinglass:liquidation-coins` 的载荷。 */
export interface LiquidationCoinsPayload {
  /** 传了 `exchange` 才回显；省略表示全市场。 */
  readonly exchange?: string;
  readonly rows: readonly LiquidationCoinRow[];
}

/** 一个交易所的清算汇总。 */
export interface LiquidationExchangeRow {
  readonly exchange: string;
  readonly liquidationUsd: number;
  readonly longLiquidationUsd?: number;
  readonly shortLiquidationUsd?: number;
}

/** `coinglass:liquidation-exchanges` 的载荷。 */
export interface LiquidationExchangesPayload {
  readonly range: LiquidationRange;
  /** 省略表示全币种合计。 */
  readonly coin?: string;
  readonly rows: readonly LiquidationExchangeRow[];
}

/** 一个交易所的未平仓合约快照。 */
export interface OpenInterestExchangeRow {
  readonly exchange: string;
  readonly symbol: string;
  readonly openInterestUsd: number;
  readonly openInterestQuantity: number;
  readonly openInterestByCoinMargin?: number;
  readonly openInterestByStableCoinMargin?: number;
  readonly openInterestChangePct1h?: number;
  readonly openInterestChangePct4h?: number;
  readonly openInterestChangePct24h?: number;
}

/** `coinglass:open-interest-exchanges` 的载荷。 */
export interface OpenInterestExchangesPayload {
  readonly coin: string;
  readonly rows: readonly OpenInterestExchangeRow[];
}

/** 一个多空比数据点。 */
export interface LongShortPoint {
  readonly time: number;
  readonly longPercent: number;
  readonly shortPercent: number;
  readonly ratio: number;
}

/** `coinglass:long-short-ratio` 的载荷。 */
export interface LongShortRatioPayload {
  readonly kind: LongShortKind;
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: string;
  readonly points: readonly LongShortPoint[];
}

/** `coinglass:funding-rate-weighted` 的载荷。 */
export interface FundingRateWeightedPayload {
  readonly coin: string;
  readonly interval: string;
  readonly weight: FundingRateWeight;
  readonly points: readonly FundingRatePoint[];
}

/** 一个期权到期日的最大痛点。 */
export interface OptionMaxPainRow {
  /** 到期日 `YYMMDD`。 */
  readonly date: string;
  readonly maxPainPrice: number;
  readonly callOpenInterest: number;
  readonly putOpenInterest: number;
  readonly callOpenInterestNotional: number;
  readonly putOpenInterestNotional: number;
}

/** `coinglass:option-max-pain` 的载荷。 */
export interface OptionMaxPainPayload {
  readonly coin: string;
  readonly exchange: string;
  readonly rows: readonly OptionMaxPainRow[];
}

/** 一个交易所的期权汇总。 */
export interface OptionInfoRow {
  readonly exchange: string;
  readonly openInterest: number;
  readonly openInterestUsd?: number;
  readonly openInterestChangePct24h?: number;
  readonly volumeUsd24h?: number;
}

/** `coinglass:option-info` 的载荷。 */
export interface OptionInfoPayload {
  readonly coin: string;
  readonly rows: readonly OptionInfoRow[];
}

/** 一个基差数据点。 */
export interface BasisPoint {
  readonly time: number;
  readonly openBasis: number;
  readonly closeBasis: number;
  readonly openChange: number;
  readonly closeChange: number;
}

/** `coinglass:basis` 的载荷。 */
export interface BasisPayload {
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: string;
  readonly points: readonly BasisPoint[];
}

/** 一个单值指数点（CGDI / CDRI）。 */
export interface IndexPoint {
  readonly time: number;
  readonly value: number;
}

/** `coinglass:cgdi` / `coinglass:cdri` 的载荷。 */
export interface IndexSeriesPayload {
  readonly points: readonly IndexPoint[];
}

/** 一个 Coinbase 溢价数据点。 */
export interface CoinbasePremiumPoint {
  readonly time: number;
  readonly premium: number;
  readonly premiumRate: number;
  readonly coinbasePrice: number;
}

/** `coinglass:coinbase-premium` 的载荷。 */
export interface CoinbasePremiumPayload {
  readonly interval: string;
  readonly points: readonly CoinbasePremiumPoint[];
}

/** 一个交易所余额行。 */
export interface ExchangeBalanceRow {
  readonly exchange: string;
  readonly totalBalance: number;
  readonly balanceChange1d?: number;
  readonly balanceChangePercent1d?: number;
  readonly balanceChange7d?: number;
  readonly balanceChangePercent7d?: number;
  readonly balanceChange30d?: number;
  readonly balanceChangePercent30d?: number;
}

/** `coinglass:exchange-balance-list` 的载荷。 */
export interface ExchangeBalanceListPayload {
  readonly coin: string;
  readonly rows: readonly ExchangeBalanceRow[];
}
