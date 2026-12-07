/**
 * 标的搜索的跨交易所排序。
 *
 * 结果先按查询相关度分档（exact ticker/代码 > 前缀 > 包含 > 名称 > 场馆），
 * 同档再按人类习惯排：股票市场优先、加密里的主流币优先。
 * 股票按交易所代码顺序浏览（A 股沪深、港股蓝筹的代码都从 1 开始），
 * 特别处理/退市整理的 A 股（`*ST` / `ST` / `PT` / `退`）一律垫到同档最后，
 * 默认列表不该以这类名字开场。只做展示排序，不改变分组身份或候选字段。
 *
 * @module dsh-invest/client/symbol-search-order
 */

import { majorRankOfBase } from './market-majors.ts';

/** 市场 tab 的展示顺序；同时用作搜索结果的同档排序。 */
export const MARKET_ORDER = [
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg',
  'etf', 'index', 'futures', 'commodity', 'fx', 'crypto', 'prediction',
  'bond', 'fund', 'macro', 'equity', 'other',
] as const;

export type MarketOrderKey = (typeof MARKET_ORDER)[number];

/** 常见计价币：同一代码有多个交易对时，代表条目优先选它。 */
const QUOTE_PRIORITY: readonly string[] = ['USDT', 'USDC', 'USD', 'FDUSD', 'BUSD', 'TUSD', 'CNY', 'HKD', 'EUR', 'JPY'];

/** 搜索归一：大小写与分隔符（`BTC/USDT` 与 `BTCUSDT` 等价）。 */
export function foldSearchText(value: string): string {
  return value.trim().toUpperCase().replace(/[\s/\-_.:]+/gu, '');
}

export interface SymbolOrderEntry {
  readonly ticker: string;
  readonly base: string;
  readonly venueLabel: string;
  readonly quote?: string;
  readonly name?: string;
  readonly type?: string;
  readonly sourceAssetClass?: string;
  readonly region?: string;
  readonly sourceOrder?: number;
  readonly eventId?: string;
}

/** 按代码聚合后的一行；`entries` 的顺序即代表条目顺序。 */
export interface SymbolOrderRow {
  readonly base: string;
  readonly name?: string;
  readonly eventTitle?: string;
  readonly entries: readonly SymbolOrderEntry[];
}

/** 计价币优先级；不在表里的排在已知币后面。 */
export function quoteRankOf(quote: string | undefined): number {
  const index = QUOTE_PRIORITY.indexOf((quote ?? '').trim().toUpperCase());
  return index === -1 ? QUOTE_PRIORITY.length : index;
}

function primaryOf(row: SymbolOrderRow): SymbolOrderEntry | undefined {
  return row.entries[0];
}

function isCrypto(entry: SymbolOrderEntry | undefined): boolean {
  if (entry === undefined) return false;
  const asset = (entry.sourceAssetClass ?? '').trim().toLowerCase();
  const type = (entry.type ?? '').trim().toLowerCase();
  return asset === 'crypto' || type === 'crypto';
}

function regionRankOf(row: SymbolOrderRow): number {
  const region = (primaryOf(row)?.region ?? 'other').trim();
  const index = (MARKET_ORDER as readonly string[]).indexOf(region);
  return index === -1 ? MARKET_ORDER.length : index;
}

function majorRankOf(row: SymbolOrderRow): number {
  return isCrypto(primaryOf(row)) ? majorRankOfBase(row.base) : Number.MAX_SAFE_INTEGER;
}

function sourceRankOf(row: SymbolOrderRow): number {
  return primaryOf(row)?.sourceOrder ?? Number.MAX_SAFE_INTEGER;
}

/** 行主文案：预测市场用事件标题，股票用名称，都没有才退回代码。 */
function displayNameOf(row: SymbolOrderRow): string {
  return row.eventTitle ?? row.name ?? row.base;
}

/** 有代码概念的股票地区：这些行按代码顺序浏览，不按名称拼音。 */
const STOCK_REGIONS: ReadonlySet<string> = new Set([
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg', 'equity',
]);

/** A 股的特别处理/退市整理前缀；港股与美股的同名公司前缀（如 STMicroelectronics）不在此列。 */
const SPECIAL_TREATMENT = /^(?:\*?ST|S\*?ST|PT|退市|退)/u;

function isStockRow(row: SymbolOrderRow): boolean {
  return STOCK_REGIONS.has((primaryOf(row)?.region ?? '').trim());
}

/** 特别处理名次：只对 A 股生效，0 在前、1 垫底。 */
function specialTreatmentRankOf(row: SymbolOrderRow): number {
  if ((primaryOf(row)?.region ?? '').trim() !== 'cn') return 0;
  return SPECIAL_TREATMENT.test((row.name ?? '').trim()) ? 1 : 0;
}

/**
 * 查询相关度档位。
 *
 * 与过滤用同一套归一（分隔符折叠），保证「命中」的行不会因为写法差异掉到低档。
 * @param query - 用户输入。
 * @param row - 一行候选。
 * @returns 0 exact / 1 prefix / 2 contains / 3 name / 4 venue / 5 无命中。
 */
export function matchTierOf(query: string, row: SymbolOrderRow): number {
  const needle = foldSearchText(query);
  if (needle === '') return 0;
  const base = foldSearchText(row.base);
  const primary = primaryOf(row);
  const ticker = primary === undefined ? '' : foldSearchText(primary.ticker);
  if (ticker === needle || base === needle) return 0;
  if (ticker.startsWith(needle) || base.startsWith(needle)) return 1;
  if (ticker.includes(needle) || base.includes(needle)) return 2;
  if (foldSearchText(primary?.name ?? row.name ?? '').includes(needle)) return 3;
  if (foldSearchText(row.eventTitle ?? '').includes(needle)) return 3;
  if (row.entries.some((entry) => foldSearchText(entry.venueLabel).includes(needle))) return 4;
  return 5;
}

/**
 * 两行候选的展示顺序。
 * @param query - 用户输入；空串时按浏览顺序。
 * @param left - 候选行。
 * @param right - 候选行。
 * @returns 排序比较值。
 */
export function compareSymbolSearchRows(query: string, left: SymbolOrderRow, right: SymbolOrderRow): number {
  const tier = matchTierOf(query, left) - matchTierOf(query, right);
  if (tier !== 0) return tier;
  const region = regionRankOf(left) - regionRankOf(right);
  if (region !== 0) return region;
  const major = majorRankOf(left) - majorRankOf(right);
  if (major !== 0) return major;
  if (isStockRow(left) && isStockRow(right)) {
    const special = specialTreatmentRankOf(left) - specialTreatmentRankOf(right);
    if (special !== 0) return special;
    const byCode = left.base.localeCompare(right.base, undefined, { numeric: true, sensitivity: 'base' });
    if (byCode !== 0) return byCode;
  }
  const byName = displayNameOf(left).localeCompare(displayNameOf(right), undefined, { numeric: true });
  if (byName !== 0) return byName;
  return sourceRankOf(left) - sourceRankOf(right);
}
