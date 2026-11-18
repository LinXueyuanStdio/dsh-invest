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
  readonly tradeDate: string;
  readonly marketMinute: string;
  readonly todayAmount: number;
  readonly previousTradeDate: string | null;
  readonly previousAmount: number | null;
  readonly changePct: number | null;
  readonly series: readonly TurnoverDay[];
  readonly unavailable: readonly ('comparison' | 'series')[];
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
}

export type HotspotGroup = 'industry' | 'concept';

export interface HotspotsPayload {
  readonly industry: readonly HotspotRow[];
  readonly concept: readonly HotspotRow[];
  readonly unavailable: readonly HotspotGroup[];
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
