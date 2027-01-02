/**
 * 首页 A 股涨幅榜的载荷映射：新浪列表给 `code`/`amount`，首页条目读 `ticker`/`turnover`。
 *
 * @module dsh-invest-provider-sina/host/rankings
 */

import { SINA_STOCK_VENUE } from '../shared/stock.ts';
import { sinaAdjustCodeOf } from './datasets.ts';

type Row = Record<string, unknown>;

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** 显式空榜可以映射。缺数组和整批坏行应交给场景判失败，不能伪装成空榜。 */
function rowsOf(data: unknown, key: 'rows' | 'quotes', valid: (row: Row) => boolean): Row[] {
  const raw = (data as Row | null)?.[key];
  if (!Array.isArray(raw)) throw new Error(`新浪榜单缺少 ${key} 数组。`);
  const rows = raw.filter((row): row is Row =>
    typeof row === 'object' && row !== null && !Array.isArray(row) && valid(row));
  if (raw.length && !rows.length) throw new Error(`新浪榜单 ${key} 没有可用行。`);
  return rows;
}

function priced(row: Row): boolean {
  return text(row['name']) && Number.isFinite(row['changePct'])
    && typeof row['price'] === 'number' && Number.isFinite(row['price']) && row['price'] > 0;
}

function stockRowsOf(data: unknown, digits: number): Row[] {
  return rowsOf(data, 'rows', row => priced(row) && text(row['code'])
    && row['code'].length === digits && /^\d+$/.test(row['code']));
}

export function flowRowsOf(data: unknown): Row[] {
  return rowsOf(data, 'rows', row => priced(row) && text(row['ticker'])
    && Number.isFinite(row['netAmount']) && Number.isFinite(row['netPct']));
}

export function sectorRowsOf(data: unknown): Row[] {
  return rowsOf(data, 'rows', row => text(row['code']) && text(row['name']) && Number.isFinite(row['changePct']));
}

/** `sina:a-share-movers` → 首页涨幅榜的行。 */
export function aShareGainersOf(data: unknown): { rows: readonly Row[] } {
  return { rows: stockRowsOf(data, 6).map(record => {
    const prefixed = sinaAdjustCodeOf(String(record['code']));
    return {
      ...record,
      ticker: record['code'],
      turnover: record['amount'],
      ...(prefixed === undefined ? {} : { target: { venue: SINA_STOCK_VENUE, ticker: prefixed } }),
    };
  }) };
}

/**
 * `sina:a-share-movers` → `market:a-share-movers`。
 *
 * 新浪只有涨幅榜；另外三榜在载荷里标 `unavailable`，界面画重试入口而不是空表。
 * @param data - dataset 载荷。
 * @returns 场景载荷。
 */
export function aShareMoversSceneOf(data: unknown): {
  gainers: Array<Record<string, unknown>>;
  losers: Array<Record<string, unknown>>;
  netInflow: Array<Record<string, unknown>>;
  netOutflow: Array<Record<string, unknown>>;
  unavailable: readonly string[];
} {
  const gainers = stockRowsOf(data, 6).map(({ code, name, price, changePct }) =>
    ({ ticker: code, name, price, changePct }));
  return {
    gainers,
    losers: [],
    netInflow: [],
    netOutflow: [],
    unavailable: ['losers', 'netInflow', 'netOutflow'],
  };
}

/** 资金流行 → 首页跌幅榜的 `{losers}`。 */
export function losersOf(data: unknown) { return { losers: flowRowsOf(data) }; }

/** 资金流行 → 首页净流出榜的 `{netOutflow}`。 */
export function netOutflowOf(data: unknown) { return { netOutflow: flowRowsOf(data) }; }

/** 行业板块行 → 首页「行业热点」榜的 `{industry}`。 */
export function sectorIndustryOf(data: unknown): { industry: readonly Record<string, unknown>[]; unavailable: readonly string[] } {
  return { industry: sectorRowsOf(data), unavailable: [] };
}

/** 概念板块行 → 首页「概念热点」榜的 `{concept}`。 */
export function sectorConceptOf(data: unknown): { concept: readonly Record<string, unknown>[]; unavailable: readonly string[] } {
  return { concept: sectorRowsOf(data), unavailable: [] };
}

/** 港股涨跌榜行 → 首页 `{gainers}` / `{losers}`。 */
export function hkGainersOf(data: unknown) { return { gainers: stockRowsOf(data, 5) }; }

/** 港股跌幅榜行 → 首页 `{losers}`。 */
export function hkLosersOf(data: unknown) { return { losers: stockRowsOf(data, 5) }; }

/** 四家交易所的主力连续合约 id。 */
const FUTURES_IDS = {
  cffex: new Set(['if', 'ic', 'ih', 'im', 't', 'tf', 'ts', 'tl']),
  shfe: new Set(['au', 'ag', 'cu', 'rb', 'ru', 'al', 'zn', 'pb', 'ni', 'sn', 'ss', 'hc', 'ao', 'bu', 'fu', 'sp', 'ad', 'br', 'op', 'cm']),
  czce: new Set(['ta', 'ma', 'sr', 'cf', 'fg', 'rm', 'oi', 'sa', 'sh', 'pk', 'ap', 'ur', 'pf', 'pr', 'sm', 'sf', 'cj', 'cy', 'pl', 'px', 'rs', 'so']),
  ine: new Set(['sc', 'nr', 'bc', 'lu', 'ec']),
} as const;

/**
 * 期货快照 → 某家交易所榜的 `{rows}`。
 * @param data - `sina:futures-movers` 的载荷。
 * @param ids - 这家交易所的合约 id。
 * @returns 榜单行；只保留有价的合约。
 */
function futuresRowsOf(
  data: unknown,
  ids: ReadonlySet<string>,
): { rows: readonly Record<string, unknown>[] } {
  const quotes = rowsOf(data, 'quotes', quote => text(quote['id'])
    && typeof quote['price'] === 'number' && Number.isFinite(quote['price']) && quote['price'] > 0);
  const rows: Array<Record<string, unknown>> = [];
  for (const quote of quotes) {
    const id = String(quote['id']).toLowerCase();
    if (!ids.has(id)) continue;
    const price = quote['price'];
    const previous = typeof quote['previousClose'] === 'number' && Number.isFinite(quote['previousClose'])
      ? quote['previousClose']
      : undefined;
    const changePct = typeof quote['changePct'] === 'number' && Number.isFinite(quote['changePct'])
      ? quote['changePct']
      : undefined;
    const symbol = id.toUpperCase();
    rows.push({
      symbol,
      product: symbol,
      close: price,
      ...(previous === undefined ? {} : { prevSettle: previous }),
      ...(changePct === undefined ? {} : { changePct }),
    });
  }
  return { rows };
}

/** 中金所榜。 */
export function futuresCffexOf(data: unknown) { return futuresRowsOf(data, FUTURES_IDS.cffex); }
/** 上期所榜。 */
export function futuresShfeOf(data: unknown) { return futuresRowsOf(data, FUTURES_IDS.shfe); }
/** 郑商所榜。 */
export function futuresCzceOf(data: unknown) { return futuresRowsOf(data, FUTURES_IDS.czce); }
/** 上期能源榜。 */
export function futuresIneOf(data: unknown) { return futuresRowsOf(data, FUTURES_IDS.ine); }
