/**
 * `sse:*` dataset 的身份、端点与载荷契约（纯常量与类型）。
 *
 * 两个面都是**全市场横截面**：ETF 份额按日期取整张表，e 互动取全市场最新问答。
 * 它们没有标的与周期轴，所以走 `provideDatasets`，不塞进 venue。
 *
 * @module dsh-invest-provider-sse/shared/datasets
 */

/** 上交所 ETF 份额（万份）。 */
export const ETF_SHARES_DATASET = 'sse:etf-shares';

/** 上证 e 互动全市场问答。 */
export const E_INTERACTION_DATASET = 'sse:e-interaction';

/** 份额查询端点。 */
export const SHARES_BASE = 'https://query.sse.com.cn';

/** 份额查询要的 Referer（不带时上游回的是带括号的非 JSON）。 */
export const SHARES_REFERER = 'https://www.sse.com.cn/';

/** ETF 份额报表的 SQL id。 */
export const SHARES_SQL_ID = 'COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L';

/** 份额一天只更新一次；6 小时足够，也避免同日反复拉整张表。 */
export const SHARES_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 问答列表更新较快，但也用不着 5 秒一次。 */
export const INTERACTION_MIN_INTERVAL_MS = 60_000;

/** 问答端点。 */
export const INTERACTION_BASE = 'https://sns.sseinfo.com';

/** 问答端点要的 Referer。 */
export const INTERACTION_REFERER = 'https://sns.sseinfo.com/';

/** 一次问答的条数下限 / 上限 / 缺省；上游按 `pageSize` 返回。 */
export const INTERACTION_LIMIT_MIN = 1;
export const INTERACTION_LIMIT_MAX = 50;
export const INTERACTION_LIMIT_DEFAULT = 20;

/** ETF 份额的一行；`shares10k` 的单位是万份。 */
export interface EtfShareRow {
  /** 裸 6 位代码。 */
  readonly code: string;
  readonly name: string;
  /** 上游的 ETF 类型（单市 / 跨市 / 跨境 / 其他）。 */
  readonly etfType: string;
  /** 份额，万份。 */
  readonly shares10k: number;
}

/** 某交易日的全部沪市 ETF 份额。 */
export interface EtfSharesPayload {
  readonly date: string;
  readonly total: number;
  readonly rows: readonly EtfShareRow[];
}

/** 一条 e 互动问答。 */
export interface EInteractionRow {
  /** 上游 `item-<id>` 里的数字 id。 */
  readonly id: string;
  readonly code: string;
  readonly name: string;
  /** 提问者昵称；页面没给时省略。 */
  readonly asker?: string;
  readonly question: string;
  /** 北京时间 `YYYY-MM-DD HH:MM`。 */
  readonly questionTime: string;
  readonly answer?: string;
  readonly answerTime?: string;
}

/** e 互动的一页问答。 */
export interface EInteractionPayload {
  readonly rows: readonly EInteractionRow[];
}

/**
 * 上交所融资融券明细（按交易日全市场）。
 *
 * 与 ETF 份额同一个查询主机，但不是同一张表：这里一行一只标的，字段是
 * 融资余额 / 融资买入 / 偿还与融券余量 / 卖出 / 偿还。**融券余额金额（`rqylje`）
 * 上交所经常不披露**，因此它是 `null` 而不是 0。
 */
export const MARGIN_TRADING_DATASET = 'sse:margin-trading';

/** 两融查询端点（与份额同一个主机）。 */
export const MARGIN_BASE = 'https://query.sse.com.cn';

/** 两融查询要的 Referer（不带时上游回非 JSON）。 */
export const MARGIN_REFERER = 'https://www.sse.com.cn/';

/** 两融明细一天只更新一次（收盘后）；6 小时足够。 */
export const MARGIN_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 缺省往回找几个自然日：周末 + 一天假期用 5 天覆盖。 */
export const MARGIN_LOOKBACK_DAYS = 5;

/** 单页上限：服务端会把 5000 压到 2000（实测），所以按它的上限翻页。 */
export const MARGIN_PAGE_SIZE = 2000;

/** 返回行数下限 / 上限 / 缺省。 */
export const MARGIN_LIMIT_MIN = 1;
export const MARGIN_LIMIT_MAX = 100;
export const MARGIN_LIMIT_DEFAULT = 50;

/** 两融明细的一行；金额单位元、数量单位股/份。 */
export interface MarginTradingRow {
  /** 裸 6 位代码。 */
  readonly code: string;
  readonly name: string;
  /** 融资余额（元）。 */
  readonly marginBalance: number;
  /** 融资买入额（元）。 */
  readonly marginBuy?: number;
  /** 融资偿还额（元）。 */
  readonly marginRepay?: number;
  /** 融券余量（股/份）。 */
  readonly shortVolume?: number;
  /** 融券卖出量（股/份）。 */
  readonly shortSellVolume?: number;
  /** 融券偿还量（股/份）。 */
  readonly shortRepayVolume?: number;
  /** 融券余额（元）；上交所不披露时为 null。 */
  readonly shortBalance: number | null;
}

/** `sse:margin-trading` 的载荷。 */
export interface MarginTradingPayload {
  /** 实际数据的交易日 `YYYY-MM-DD`。 */
  readonly date: string;
  /** 上游自报的当日总行数（全市场，未截断）。 */
  readonly total: number;
  readonly rows: readonly MarginTradingRow[];
}
