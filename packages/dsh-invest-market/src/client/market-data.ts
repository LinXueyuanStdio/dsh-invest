/**
 * 本页消费的 dataset 载荷形状（provider 与界面之间的稳定契约）。
 *
 * 这里**复制**了 provider 的载荷类型，而不是去 import 别人的源码：子插件之间不
 * 横向依赖，页面只认「dataset id + JSON 形状」。形状的来源：
 *  · `integrations/dsh-invest-provider-sina/src/shared/datasets.ts`（`sina:global`）
 *  · `integrations/dsh-invest-provider-tencent-finance/src/shared/datasets.ts`
 *    （`tencent:index-quotes` / `tencent:turnover`）
 *  · `integrations/dsh-invest-provider-eastmoney/src/shared/datasets.ts`
 *    （`eastmoney:breadth` / `movers` / `hotspots` / `trends` / `headlines` / `flash`）
 *
 * provider 改字段时这里会先红（页面渲染不出），这正是要的：不要静默画半张表。
 *
 * @module dsh-invest-market/client/market-data
 */

// ── sina:global ────────────────────────────────────────────────────────────

export type GlobalAssetId =
  | 'sse' | 'hangSeng' | 'nasdaq' | 'kospi' | 'nikkei' | 'brent' | 'newYorkGold';

export interface GlobalQuote {
  readonly id: GlobalAssetId;
  readonly price: number;
  readonly previousClose: number | null;
  readonly open: number | null;
  readonly high: number | null;
  readonly low: number | null;
  readonly change: number;
  readonly changePct: number;
  readonly marketTime?: string;
}

export interface GlobalPayload {
  readonly quotes: readonly GlobalQuote[];
  readonly unavailable: readonly GlobalAssetId[];
}

// ── tencent:index-quotes ───────────────────────────────────────────────────

export type IndexId = 'sse' | 'szse' | 'chinext' | 'star50';

export type MarketStatus = 'preopen' | 'auction' | 'trading' | 'break' | 'closed';

export interface IndexQuote {
  readonly id: IndexId;
  readonly ticker: string;
  readonly price: number;
  readonly previousClose: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly change: number;
  readonly changePct: number;
  readonly amount: number;
  readonly marketTime: string;
}

export interface IndexQuotesPayload {
  readonly marketStatus: MarketStatus;
  readonly quotes: readonly IndexQuote[];
  readonly unavailable: readonly IndexId[];
}

// ── tencent:turnover ───────────────────────────────────────────────────────

export interface TurnoverDay {
  readonly date: string;
  readonly amount: number;
}

export interface TurnoverPayload {
  /** 近 N 个交易日的两市成交额，按日期升序。 */
  readonly points: readonly TurnoverDay[];
}

// ── eastmoney:breadth ──────────────────────────────────────────────────────

export interface MarketBreadth {
  readonly rising: number;
  readonly falling: number;
  readonly flat: number;
}

// ── eastmoney:movers / capital-flow ────────────────────────────────────────

export interface MoverRow {
  readonly ticker: string;
  readonly name: string;
  readonly price: number;
  readonly changePct: number;
  readonly netInflow?: number;
}

export type MoverSection = 'gainers' | 'losers' | 'netInflow' | 'netOutflow';

export interface MoversPayload {
  readonly gainers: readonly MoverRow[];
  readonly losers: readonly MoverRow[];
  readonly netInflow: readonly MoverRow[];
  readonly netOutflow: readonly MoverRow[];
  readonly unavailable: readonly MoverSection[];
}

// ── eastmoney:hotspots ─────────────────────────────────────────────────────

export interface HotspotRow {
  readonly code: string;
  readonly name: string;
  readonly changePct: number;
  readonly price?: number;
}

export type HotspotGroup = 'industry' | 'concept';

export interface HotspotsPayload {
  readonly industry: readonly HotspotRow[];
  readonly concept: readonly HotspotRow[];
  readonly unavailable: readonly HotspotGroup[];
}

// ── 海外快照（sina:hk / sina:us / sina:futures / sina:metals） ────────────

/**
 * 一段海外行情。
 *
 * 载荷**不带名称**：新浪的行情端点是 GBK，名字解码必然乱码；界面按 id 自己写
 * 标签（与 `sina:global` 同一约定）。
 */
export interface OverseasQuote {
  readonly id: string;
  readonly price: number;
  readonly previousClose: number | null;
  readonly open: number | null;
  readonly high: number | null;
  readonly low: number | null;
  readonly change: number;
  /** 百分数：`-1.89` 表示 −1.89%。 */
  readonly changePct: number;
  readonly marketTime?: string;
}

/** `sina:hk` / `sina:us` / `sina:futures` / `sina:metals` 的载荷。 */
export interface OverseasPayload {
  readonly quotes: readonly OverseasQuote[];
  readonly unavailable: readonly string[];
}

// ── sina:convertibles ────────────────────────────────────────────────────

/** 可转债的一行（新浪 JSON 列表，中文名可用）。 */
export interface ConvertibleRow {
  readonly code: string;
  readonly name: string;
  readonly price: number;
  readonly change: number;
  readonly changePct: number;
  readonly open?: number;
  readonly high?: number;
  readonly low?: number;
  /** 成交额（元）。 */
  readonly amount?: number;
  readonly volume?: number;
  readonly marketTime?: string;
}

/** `sina:convertibles` 的载荷。 */
export interface ConvertiblesPayload {
  readonly rows: readonly ConvertibleRow[];
}

// ── eastmoney:etf-quotes ─────────────────────────────────────────────────

/** 场内 ETF 的一行。 */
export interface EtfQuoteRow {
  readonly code: string;
  readonly name: string;
  readonly price: number;
  /** 涨跌额；上游缺省时省略。 */
  readonly change?: number;
  readonly changePct: number;
  /** 成交额（元）。 */
  readonly amount?: number;
  readonly volume?: number;
  /** 1 = 沪，0 = 深。 */
  readonly market?: number;
  readonly open?: number;
  readonly high?: number;
  readonly low?: number;
}

/** `eastmoney:etf-quotes` 的载荷。 */
export interface EtfQuotesPayload {
  readonly rows: readonly EtfQuoteRow[];
}

// ── coingecko:top-coins ──────────────────────────────────────────────────

/** 市值榜的一行。 */
export interface TopCoinRow {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly rank: number;
  readonly price: number;
  readonly changePct24h: number;
  readonly marketCap?: number;
  readonly volume24h?: number;
}

/** `coingecko:top-coins` 的载荷。 */
export interface TopCoinsPayload {
  readonly rows: readonly TopCoinRow[];
}

// ── coingecko:global-stats ───────────────────────────────────────────────

/** 全球加密市场总览。 */
export interface GlobalStatsPayload {
  readonly totalMarketCapUsd: number;
  readonly totalVolumeUsd: number;
  readonly btcDominancePct: number;
  readonly marketCapChangePct24h: number;
  readonly activeCoins: number;
}

// ── lixinger:index-fundamental ────────────────────────────────────────────

/** 指数估值与历史分位（理杏仁；需要 Token）。 */
export interface IndexFundamentalPayload {
  readonly market: 'cn' | 'hk' | 'us';
  readonly index: string;
  readonly asOf?: string;
  readonly peTtm?: number;
  readonly peTtmPercentile10y?: number;
  readonly pb?: number;
  readonly pbPercentile10y?: number;
  readonly psTtm?: number;
  readonly dividendYieldPercent?: number;
  readonly dividendYieldPercentile10y?: number;
  readonly marketCap?: number;
  readonly close?: number;
  readonly changePercent?: number;
}

// ── lixinger:fund-profile / fund-net-value ───────────────────────────────

/** 公募基金/ETF 的基础资料（理杏仁；需要 Token）。 */
export interface FundProfilePayload {
  readonly ticker: string;
  readonly name?: string;
  readonly shortName?: string;
  readonly fundType?: string;
  readonly exchange?: string;
  readonly inceptionDate?: string;
  readonly delistedDate?: string;
}

/** 一个交易日的净值。 */
export interface FundNetValuePoint {
  readonly date: string;
  readonly netValue: number;
}

/** `lixinger:fund-net-value` 的载荷。 */
export interface FundNetValuePayload {
  readonly ticker: string;
  readonly rows: readonly FundNetValuePoint[];
}

// ── eastmoney:hk-movers / us-movers ──────────────────────────────────────

/** 海外个股榜单的一行。 */
export interface OverseasMoverRow {
  readonly code: string;
  readonly name: string;
  readonly price: number;
  readonly changePct: number;
  readonly market?: number;
}

/** `eastmoney:hk-movers` / `eastmoney:us-movers` 的载荷。 */
export interface OverseasMoversPayload {
  readonly gainers: readonly OverseasMoverRow[];
  readonly losers: readonly OverseasMoverRow[];
  readonly unavailable: readonly ('gainers' | 'losers')[];
}

// ── eastmoney:hot-sectors ─────────────────────────────────────────────────

/** 热门板块的一行（东财行业板块涨幅榜）。 */
export interface HotSectorRow {
  /** 东财板块代码（`BK0475`），不是 6 位股票代码。 */
  readonly code: string;
  readonly name: string;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 领涨股名称；板块没有领涨股时不出现。 */
  readonly leader?: string;
  /** 主力净流入（元）；上游没有这一格时不出现。 */
  readonly inflow?: number;
}

/** `eastmoney:hot-sectors` 的载荷。 */
export interface HotSectorsPayload {
  readonly rows: readonly HotSectorRow[];
}

// ── eastmoney:capital-flow ────────────────────────────────────────────────

/** 主力资金净流入榜的一行。 */
export interface CapitalFlowRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 主力净流入（元；净流出为负）。 */
  readonly mainNet: number;
  /** 主力净流入净占比（百分数；净流出为负）。 */
  readonly mainPct: number;
}

/** `eastmoney:capital-flow` 的载荷。 */
export interface CapitalFlowPayload {
  readonly rows: readonly CapitalFlowRow[];
}

// ── eastmoney:limit-up ────────────────────────────────────────────────────

/** 涨停池的一行。 */
export interface LimitUpRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 连板数；上游缺这个字段时不出现。 */
  readonly streak?: number;
  /** 首次封板时间 `HH:MM:SS`；上游给不出时不出现。 */
  readonly time?: string;
  /** 涨停原因（东财把行业板块名当原因）。 */
  readonly reason?: string;
  /** 所属行业。 */
  readonly industry?: string;
}

/** `eastmoney:limit-up` 的载荷。 */
export interface LimitUpPayload {
  /** 当日涨停池的总只数（可能大于本次返回的 `rows.length`）。 */
  readonly count: number;
  readonly rows: readonly LimitUpRow[];
}

// ── eastmoney:trends ───────────────────────────────────────────────────────

export interface IndexTrendPoint {
  readonly time: string;
  readonly price: number;
  readonly averagePrice: number;
}

export interface IndexTrend {
  readonly id: string;
  readonly previousClose: number;
  readonly points: readonly IndexTrendPoint[];
}

export interface TrendsPayload {
  readonly series: readonly IndexTrend[];
  readonly unavailable: readonly string[];
}

// ── eastmoney:headlines / flash ────────────────────────────────────────────

export interface NewsItem {
  readonly id: string;
  readonly title: string;
  readonly time: string;
  readonly summary: string;
  readonly url?: string;
}

export interface NewsPayload {
  readonly items: readonly NewsItem[];
}

// ── eastmoney:index-constituents ───────────────────────────────────────────

/** 一只指数成分股。 */
export interface IndexConstituent {
  /** 6 位证券代码。 */
  readonly code: string;
  readonly name: string;
  /** 1 = 沪，0 = 深/北；官方来源可能只给交易所名。 */
  readonly market?: number;
  /** 交易所原文（官方来源）。 */
  readonly exchange?: string;
  /** 权重百分数（0.498 = 0.498%）。 */
  readonly weightPercent?: number;
  /** 纳入日期。 */
  readonly includedAt?: string;
}

/** `eastmoney:board-members` 的载荷。 */
export interface BoardMembersPayload {
  readonly board: string;
  readonly rows: readonly IndexConstituent[];
}

/** `eastmoney:index-constituents` 的载荷。 */
export interface IndexConstituentsPayload {
  readonly index: string;
  readonly asOf?: string;
  readonly source?: string;
  readonly rows: readonly IndexConstituent[];
}

// ── tencent:quotes（一页成分股的批量行情） ────────────────────────────────

/** 一条带市场前缀的批量行情（`tencent:quotes`）。 */
export interface BatchQuote {
  /** `sh600519` / `sz000001` / `bj430047`。 */
  readonly symbol: string;
  readonly price: number;
  readonly previousClose: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly change: number;
  /** 百分数：`1.2` 表示 +1.2%。 */
  readonly changePct: number;
  /** 当日成交额（元）。 */
  readonly amount: number;
  /** 上游行情时间（`YYYY-MM-DD HH:MM:SS`）。 */
  readonly marketTime: string;
}

/** `tencent:quotes` 的载荷。 */
export interface BatchQuotesPayload {
  readonly quotes: readonly BatchQuote[];
  /** 这一批里腾讯没给出有效报价的代码。 */
  readonly unavailable: readonly string[];
}


/** `eastmoney:stock-sectors` 的载荷。 */
export interface StockSectorRow {
  readonly code: string;
  readonly name: string;
  readonly price?: number;
  readonly changePct?: number;
}

export interface StockSectorsPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly sectors: readonly StockSectorRow[];
}


export interface FundFlowPoint {
  readonly date: string;
  readonly mainNet: number;
  readonly mainPct: number;
  readonly smallNet?: number;
  readonly mediumNet?: number;
  readonly largeNet?: number;
  readonly superLargeNet?: number;
}

export interface FundFlowPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly summary?: FundFlowPoint;
  readonly points: readonly FundFlowPoint[];
}


export interface ResearchItem {
  readonly id: string;
  readonly title: string;
  readonly org: string;
  readonly publishedAt: string;
  readonly rating?: string;
  readonly url?: string;
}

export interface StockResearchPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly hits: number;
  readonly items: readonly ResearchItem[];
}


export interface OwnershipSection<T> {
  readonly status: 'ready' | 'empty' | 'error';
  readonly rows: readonly T[];
  readonly message?: string;
}

export interface StockOwnershipPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly sections: {
    readonly dragonTiger: OwnershipSection<{
      date: string; reason: string; netBuy: number; turnover?: number;
    }>;
    readonly margin: OwnershipSection<{
      date: string; financingBalance?: number; securitiesBalance?: number; totalBalance?: number;
    }>;
    readonly holders: OwnershipSection<{
      date: string; holderNum: number; changeRatio?: number; avgShares?: number;
    }>;
    readonly dividends: OwnershipSection<{
      date: string; bonusRmb?: number; transferRatio?: number; bonusRatio?: number; plan?: string;
    }>;
    readonly blockTrades: OwnershipSection<{
      date: string; price?: number; premiumPct?: number; volume?: number; amount?: number; buyer?: string; seller?: string;
    }>;
  };
}


export interface EtfHoldingsPayload {
  readonly venue?: string;
  readonly ticker?: string;
  readonly asOf?: string;
  readonly rows: readonly IndexConstituent[];
}


export interface IndexValuationPayload {
  readonly index: string;
  readonly asOf: string;
  readonly peTotal?: number;
  readonly peCalculation?: number;
  readonly dividendYieldTotalPercent?: number;
  readonly dividendYieldCalculationPercent?: number;
}

/**
 * `lixinger:index-fundamental` 的载荷。
 *
 * 分位点与股息率都是**百分数**（`67.34` 表示 67.34%），由 host 半从上游的
 * 0–1 比率换算过；界面不再乘 100。
 */
export interface LixingerIndexValuationPayload {
  readonly index: string;
  readonly asOf?: string;
  readonly peTtm?: number;
  readonly peTtmPercentile10y?: number;
  readonly peTtmPercentile5y?: number;
  readonly pb?: number;
  readonly pbPercentile10y?: number;
  readonly psTtm?: number;
  readonly dividendYieldPercent?: number;
  readonly dividendYieldPercentile10y?: number;
  readonly marketCap?: number;
  readonly close?: number;
  readonly changePercent?: number;
}

/** `lixinger:company-fundamental` 的载荷（同样是百分数口径）。 */
export interface LixingerCompanyFundamentalPayload {
  readonly ticker: string;
  readonly name?: string;
  readonly fsTableType?: string;
  readonly asOf?: string;
  readonly peTtm?: number;
  readonly peTtmPercentile10y?: number;
  readonly pb?: number;
  readonly pbPercentile10y?: number;
  readonly psTtm?: number;
  readonly dividendYieldPercent?: number;
  readonly dividendYieldPercentile10y?: number;
  readonly marketCap?: number;
  readonly price?: number;
}




export interface OptionContract {
  readonly code: string;
  readonly name: string;
  readonly type: 'call' | 'put';
  readonly strike: number;
  readonly last?: number;
  readonly changePct?: number;
  readonly openInterest?: number;
  readonly volume?: number;
}

export interface OptionChainPayload {
  readonly underlying: string;
  readonly month: string;
  readonly rows: readonly OptionContract[];
}


export interface RelatedEtfRow {
  readonly code: string;
  readonly name: string;
  readonly shortName?: string;
  readonly market?: string;
}

export interface RelatedEtfsPayload {
  readonly index: string;
  readonly rows: readonly RelatedEtfRow[];
}

/** `lixinger:company-financials` 的一个报告期。 */
export interface FinancialPeriodRow {
  readonly period: string;
  readonly reportType?: string;
  readonly revenue?: number;
  readonly netProfit?: number;
  readonly netProfitDeducted?: number;
  readonly grossMarginPercent?: number;
  readonly roePercent?: number;
  readonly debtRatioPercent?: number;
  readonly eps?: number;
  readonly operatingCashFlow?: number;
}

/** `lixinger:company-financials` 的载荷（按报告期从新到旧）。 */
export interface CompanyFinancialsPayload {
  readonly ticker: string;
  readonly name?: string;
  readonly fsTableType?: string;
  readonly rows: readonly FinancialPeriodRow[];
}

/** `lixinger:company-dividend` 的一行（只保留界面用到的字段）。 */
export interface LixingerDividendRow {
  readonly date: string;
  readonly exDate?: string;
  readonly dividendPerShare?: number;
  readonly dividendAmount?: number;
  readonly content?: string;
}

/** `lixinger:company-dividend` 的载荷。 */
export interface LixingerDividendPayload {
  readonly market: 'cn' | 'hk' | 'us';
  readonly ticker: string;
  readonly rows: readonly LixingerDividendRow[];
}

/** `lixinger:company-equity-change` 的一行（只保留界面用到的字段）。 */
export interface LixingerEquityRow {
  readonly date: string;
  readonly changeReason?: string;
  readonly totalShares?: number;
  readonly floatSharesA?: number;
  readonly restrictedSharesA?: number;
}

/** `lixinger:company-equity-change` 的载荷。 */
export interface LixingerEquityPayload {
  readonly market: 'cn' | 'hk' | 'us';
  readonly ticker: string;
  readonly rows: readonly LixingerEquityRow[];
}
