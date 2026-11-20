/**
 * dataset 的身份与载荷形状。
 *
 * 与核心的 `DatasetProvider` 契约分开：这里只有 id、字段名与可序列化类型，
 * 没有 `read`。解析与请求在 `host/`。
 *
 * 单位约定（跟着界面走，不跟着上游走）：
 *  · 百分比字段一律是**百分数**（`2.97` 表示 2.97%），上游的 `0.0297` 在 host 半换算；
 *  · 分位点同样折成 0–100；上游的 `cvpos` 是 0–1；
 *  · 金额是元，点位/股价是上游原值。
 *
 * @module dsh-invest-provider-lixinger/shared/dataset
 */

/** 指数 → 跟踪它的场内 ETF。 */
export const TRACKING_FUND_DATASET = 'lixinger:tracking-fund';

/** 指数估值与历史分位（PE/PB/PS/股息率）。 */
export const INDEX_FUNDAMENTAL_DATASET = 'lixinger:index-fundamental';

/** 指数成分名单。 */
export const INDEX_CONSTITUENTS_DATASET = 'lixinger:index-constituents';

/** A 股个股估值与历史分位。 */
export const COMPANY_FUNDAMENTAL_DATASET = 'lixinger:company-fundamental';

/** A 股个股的年报财务指标（多期）。 */
export const COMPANY_FINANCIALS_DATASET = 'lixinger:company-financials';

/** 公募基金/ETF 的基础信息。 */
export const FUND_PROFILE_DATASET = 'lixinger:fund-profile';

/** 公募基金/ETF 的净值序列。 */
export const FUND_NET_VALUE_DATASET = 'lixinger:fund-net-value';

// ── tracking-fund ──────────────────────────────────────────────────────────

/** 一只跟踪该指数的 ETF。 */
export interface TrackingFundRow {
  /** 6 位场内代码。 */
  readonly code: string;
  /** 基金全称（上游 `name`）。 */
  readonly name: string;
  /** 基金简称（上游 `shortName`）；缺省时界面用全称。 */
  readonly shortName?: string;
  /** 交易所，由上游 `exchange` 或代码前缀推断。 */
  readonly market?: 'sh' | 'sz';
}

/** `lixinger:tracking-fund` 的载荷。 */
export interface TrackingFundPayload {
  /** 请求里的 6 位指数代码，原样回显（页面按它做缓存键）。 */
  readonly index: string;
  /** 只含 ETF；上游的普通指数基金在这里被过滤掉。 */
  readonly rows: readonly TrackingFundRow[];
}

// ── index-fundamental ──────────────────────────────────────────────────────

/** `lixinger:index-fundamental`：一个指数最近一个交易日的估值与分位。 */
export interface IndexFundamentalPayload {
  readonly index: string;
  /** 数据日期 YYYY-MM-DD（北京时间）；上游没有当日数据时缺席。 */
  readonly asOf?: string;
  /** PE-TTM（总市值加权）。 */
  readonly peTtm?: number;
  /** PE-TTM 在近 10 年里的分位（0–100，越低越便宜）。 */
  readonly peTtmPercentile10y?: number;
  /** PE-TTM 在近 5 年里的分位（0–100）。 */
  readonly peTtmPercentile5y?: number;
  readonly pb?: number;
  readonly pbPercentile10y?: number;
  readonly psTtm?: number;
  /** 股息率（百分数）。 */
  readonly dividendYieldPercent?: number;
  readonly dividendYieldPercentile10y?: number;
  /** 总市值（元）。 */
  readonly marketCap?: number;
  /** 收盘点位。 */
  readonly close?: number;
  /** 当日涨跌幅（百分数）。 */
  readonly changePercent?: number;
}

// ── index-constituents ─────────────────────────────────────────────────────

/** 成分股的一行；上游只给代码与名称，没有权重。 */
export interface ConstituentRow {
  /** 6 位证券代码。 */
  readonly code: string;
  readonly name: string;
}

/** `lixinger:index-constituents` 的载荷。 */
export interface IndexConstituentsPayload {
  readonly index: string;
  /** 上游 `date: latest` 的返回没有日期字段，所以没有 `asOf`。 */
  readonly rows: readonly ConstituentRow[];
}

// ── company-fundamental ────────────────────────────────────────────────────

/** `lixinger:company-fundamental`：一只个股最近一个交易日的估值与分位。 */
export interface CompanyFundamentalPayload {
  /** 市场（`cn` / `hk` / `us`）。 */
  readonly market: 'cn' | 'hk' | 'us';
  /** 归一后的代码：A 股 6 位、港股 5 位、美股大写。 */
  readonly ticker: string;
  readonly name?: string;
  /** 上游的财报类型（`non_financial` / `bank` / `security` / `insurance` / …），诊断用。 */
  readonly fsTableType?: string;
  readonly asOf?: string;
  readonly peTtm?: number;
  readonly peTtmPercentile10y?: number;
  readonly pb?: number;
  readonly pbPercentile10y?: number;
  readonly psTtm?: number;
  readonly dividendYieldPercent?: number;
  readonly dividendYieldPercentile10y?: number;
  /** 总市值（元）。 */
  readonly marketCap?: number;
  /** 股价（元）。 */
  readonly price?: number;
}

// ── company-financials ─────────────────────────────────────────────────────

/** 一个报告期的财务指标；金额是元，比率是百分数。 */
export interface FinancialPeriodRow {
  /** 报告期 `YYYY-MM-DD`（如 `2025-12-31`）。 */
  readonly period: string;
  /** 上游的报告类型（`annual_report` 等）。 */
  readonly reportType?: string;
  /** 营业总收入。 */
  readonly revenue?: number;
  /** 归属于母公司普通股股东的净利润。 */
  readonly netProfit?: number;
  /** 扣非归母净利润。 */
  readonly netProfitDeducted?: number;
  /** 毛利率（百分数；银行/证券/保险没有这一项）。 */
  readonly grossMarginPercent?: number;
  /** 加权 ROE（百分数）。 */
  readonly roePercent?: number;
  /** 资产负债率（百分数）。 */
  readonly debtRatioPercent?: number;
  /** 基本每股收益（元）。 */
  readonly eps?: number;
  /** 经营活动产生的现金流量净额。 */
  readonly operatingCashFlow?: number;
}

/** `lixinger:company-financials` 的载荷（按报告期从新到旧）。 */
export interface CompanyFinancialsPayload {
  readonly market: 'cn' | 'hk' | 'us';
  readonly ticker: string;
  readonly name?: string;
  readonly fsTableType?: string;
  readonly rows: readonly FinancialPeriodRow[];
}

// ── fund-profile / fund-net-value ──────────────────────────────────────────

/** `lixinger:fund-profile` 的载荷。 */
export interface FundProfilePayload {
  readonly ticker: string;
  readonly name?: string;
  readonly shortName?: string;
  /** 上游 `fundSecondLevel`：`company` / `hybrid` / `bond` / `QDII` / `reit` / `fof` / `commodity`。 */
  readonly fundType?: string;
  /** `sh` / `sz` 是场内，`jj` 是场外。 */
  readonly exchange?: string;
  /** 合同生效日 `YYYY-MM-DD`。 */
  readonly inceptionDate?: string;
  /** 退市日 `YYYY-MM-DD`。 */
  readonly delistedDate?: string;
}

/** 一个交易日的净值。 */
export interface FundNetValuePoint {
  readonly date: string;
  readonly netValue: number;
}

/** `lixinger:fund-net-value` 的载荷（按日期从新到旧）。 */
export interface FundNetValuePayload {
  readonly ticker: string;
  readonly rows: readonly FundNetValuePoint[];
}
