/**
 * 腾讯行情 / 发现页 dataset 的身份、参数与载荷契约（纯常量与类型）。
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

/** 两市成交额趋势：近 N 个交易日的每日总额。 */
export const TURNOVER_DATASET = 'tencent:turnover';

/** 行情报价端点；`q=` 后接逗号分隔的代码。 */
export const QUOTE_URL = 'https://qt.gtimg.cn/q=';

/**
 * 成交额趋势端点（新版日线）。
 *
 * **必须用 `newfqkline`，不能用 `fqkline`**：`fqkline` 的日线行只有
 * `[date, open, close, high, low, volume]`，没有成交额（`a-stock-data` §1.2 明说
 * 「本接口没有成交额」）；`newfqkline` 的行多出几列，**下标 8 是成交额，单位万元**。
 * 两个端点都在 `ifzq.gtimg.cn` / `web.ifzq.gtimg.cn` 上，主备回退与日线 K 共用。
 */
export const TURNOVER_PATH = '/appstock/app/newfqkline/get';

/** 出站 UA（腾讯对没有 UA 的请求更容易风控）。 */
export const USER_AGENT = 'dsh-invest-provider-tencent-finance/0.3 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 指数快照的轮询下限；交易时段参考插件是 5s。 */
export const INDEX_QUOTES_MIN_INTERVAL_MS = 5000;

/**
 * 成交额趋势的轮询下限 / 读缓存 TTL（60s）。
 *
 * 载荷是**日频**序列：历史 bar 收盘后不再变，只有「今天」那一根在盘中随成交
 * 累加。60s 既能让卡片在盘中跟到今日累计，又只有指数快照的 1/12 频率；每次读
 * 固定两个上游请求（沪、深各一），一分钟最多 2 次，远低于腾讯的限流。
 */
export const TURNOVER_MIN_INTERVAL_MS = 60_000;

/** 读缓存 TTL；与轮询下限一致，同一分钟内的多张卡只打一次上游。 */
export const TURNOVER_CACHE_TTL_MS = 60_000;

/** 成交额趋势最少取 1 个交易日。 */
export const TURNOVER_LIMIT_MIN = 1;

/** 成交额趋势最多取 100 个交易日；卡片/详情读不完更长的序列。 */
export const TURNOVER_LIMIT_MAX = 100;

/** 缺省交易日数（与首页期望目录里写的 `{ limit: 30 }` 一致）。 */
export const TURNOVER_DEFAULT_LIMIT = 30;

/**
 * 多取几根再截断。
 *
 * 两个指数正常同一天开市，但上游偶尔缺某一根（例如指数当日尚未出 bar）；多取
 * 几根再做交易日交集，仍能凑满用户要的 `limit`，而不是少画一天。
 */
export const TURNOVER_FETCH_SLACK = 5;

/** 4 个 A 股指数。 */
export const INDEX_CODES = [
  { id: 'sse', code: 'sh000001' },
  { id: 'szse', code: 'sz399001' },
  { id: 'chinext', code: 'sz399006' },
  { id: 'star50', code: 'sh000680' },
] as const;

/** 一个指数 id。 */
export type IndexId = typeof INDEX_CODES[number]['id'];

/**
 * 两市成交额用到的两个指数：上证综指（沪市）+ 深证成指（深市）。
 *
 * 与日线 K 线里「指数」的写法一致：`sh` / `sz` 前缀必须写全，否则裸 6 位会被
 * 当成个股或另一个市场的指数。
 */
export const TURNOVER_CODES = ['sh000001', 'sz399001'] as const;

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
export interface TurnoverPoint {
  /** 交易日 `YYYY-MM-DD`。 */
  readonly date: string;
  /** 当日两市成交额合计（元）。 */
  readonly amount: number;
}

/**
 * `tencent:turnover` 的载荷（首发契约：按日期升序的逐日成交额）。
 *
 * 其余字段是给**已发布的行情页**（`dsh-invest-market` 的脉搏区）保留的兼容投影：
 * 它按「今日累计 / 上一交易日 / 近 5 日」的旧形状读同一份 dataset，不能因为首页
 * 卡片改成逐日趋势就整块渲染失败。它们全部由 {@link TurnoverPayload.points}
 * 派生，不额外发请求；新消费方只读 `points`，不要再依赖这些字段。
 *
 * @deprecated 除 `points` 外的字段仅用于兼容 `dsh-invest-market`。
 */
export interface TurnoverPayload {
  /** 近 N 个交易日的两市成交额，按日期升序。 */
  readonly points: readonly TurnoverPoint[];

  /** @deprecated 用 `points.at(-1)?.date`。 */
  readonly tradeDate: string;
  /** @deprecated 日频数据没有分钟；兼容字段固定 `1500`（收盘）。 */
  readonly marketMinute: string;
  /** @deprecated 用 `points.at(-1)?.amount`。 */
  readonly todayAmount: number;
  /** @deprecated 用 `points.at(-2)?.date`。 */
  readonly previousTradeDate: string | null;
  /** @deprecated 用 `points.at(-2)?.amount`。 */
  readonly previousAmount: number | null;
  /** @deprecated 由最后两个 `points` 计算。 */
  readonly changePct: number | null;
  /** @deprecated 与 `points` 相同。 */
  readonly series: readonly TurnoverPoint[];
  /** @deprecated 空序列时是 `['comparison', 'series']`，否则 `[]`。 */
  readonly unavailable: readonly ('comparison' | 'series')[];
}
