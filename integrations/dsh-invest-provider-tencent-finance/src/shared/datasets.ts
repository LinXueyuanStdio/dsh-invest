/**
 * 腾讯行情侧栏 dataset 的身份、参数与载荷契约（纯常量与类型）。
 *
 * 与 K 线/目录不同，这些数据没有标的与周期轴，是「某一刻的一张表」——正好是
 * `DatasetProvider` 的形状。
 *
 * 载荷是**卡片与 provider 之间的稳定契约**：不直接透传上游 `~` 分隔的位置字段。
 *
 * @module dsh-invest-provider-tencent-finance/shared/datasets
 */

/** 4 个 A 股指数的最新快照 + 交易状态。 */
export const INDEX_QUOTES_DATASET = 'tencent:index-quotes';

/** 两市成交额：今日累计、上一交易日同期、近 5 日总额。 */
export const TURNOVER_DATASET = 'tencent:turnover';

/** 行情报价端点；`q=` 后接逗号分隔的代码。 */
export const QUOTE_URL = 'https://qt.gtimg.cn/q=';

/** 成交额历史端点；`code=` 后接单个代码。 */
export const DAY_QUERY_URL = 'https://web.ifzq.gtimg.cn/appstock/app/day/query?code=';

/** 出站 UA（腾讯对没有 UA 的请求更容易风控）。 */
export const USER_AGENT = 'dsh-invest-provider-tencent-finance/0.2 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 指数快照的轮询下限；交易时段参考插件是 5s。 */
export const INDEX_QUOTES_MIN_INTERVAL_MS = 5000;

/** 成交额的轮询下限；参考插件是 10s。 */
export const TURNOVER_MIN_INTERVAL_MS = 10_000;

/** 成交额历史最多取几天的比较序列（上游只回 5 天）。 */
export const TURNOVER_DAYS_MAX = 5;

/** 4 个 A 股指数。 */
export const INDEX_CODES = [
  { id: 'sse', code: 'sh000001' },
  { id: 'szse', code: 'sz399001' },
  { id: 'chinext', code: 'sz399006' },
  { id: 'star50', code: 'sh000680' },
] as const;

/** 一个指数 id。 */
export type IndexId = typeof INDEX_CODES[number]['id'];

/** 两市成交额用到的两个市场代码（沪综指 + 深综指）。 */
export const TURNOVER_CODES = ['sh000001', 'sz399106'] as const;

/** 交易状态。 */
export type MarketStatus = 'preopen' | 'auction' | 'trading' | 'break' | 'closed';

/** 一个指数的最新快照。 */
export interface IndexQuote {
  readonly id: IndexId;
  readonly ticker: string;
  readonly price: number;
  readonly previousClose: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly change: number;
  /** 百分数。 */
  readonly changePct: number;
  /** 当日成交额（元）。 */
  readonly amount: number;
  /** 上游行情时间（`YYYY-MM-DD HH:MM:SS`）。 */
  readonly marketTime: string;
}

/** `tencent:index-quotes` 的载荷。 */
export interface IndexQuotesPayload {
  readonly marketStatus: MarketStatus;
  readonly quotes: readonly IndexQuote[];
  readonly unavailable: readonly IndexId[];
}

/** 成交趋势的一个交易日。 */
export interface TurnoverDay {
  readonly date: string;
  /** 当日收盘时的累计成交额（元）。 */
  readonly amount: number;
}

/** `tencent:turnover` 的载荷。 */
export interface TurnoverPayload {
  readonly tradeDate: string;
  readonly marketMinute: string;
  readonly todayAmount: number;
  readonly previousTradeDate: string | null;
  readonly previousAmount: number | null;
  readonly changePct: number | null;
  /** 近 N 个交易日的总额，按日期升序。 */
  readonly series: readonly TurnoverDay[];
  /** 这次没算出来的部分（`comparison` / `series`）；空数组表示都齐。 */
  readonly unavailable: readonly ('comparison' | 'series')[];
}
