import { numberOf, officialDate, type IndexValuationPayload } from '../shared/datasets.ts';

// 中证指数估值日报没有 indexCode，用中英文简称共同校验。peg 是该日报的滚动市盈率。
const names = new Map([
  ['000300', ['沪深300', 'CSI 300']],
  ['000001', ['上证指数', 'SSE Index']],
]);

function matches(row: unknown, index: string): row is Record<string, unknown> {
  const name = names.get(index);
  return !!name && !!row && typeof row === 'object' && 'indexName' in row && 'indexNameEn' in row
    && row.indexName === name[0] && row.indexNameEn === name[1];
}

// 估值曲线会在休市日延用上一交易日的值。只对官方交易日取样，窗口为 (T-10年, T]。
export function percentile(index: string, date: string, current: number, calendar: unknown, history: unknown) {
  if (!Array.isArray(calendar) || !Array.isArray(history)) return;
  const start = String(Number(date.slice(0, 4)) - 10) + date.slice(4);
  const sessions = new Set<string>();
  for (const day of calendar) {
    if (typeof day !== 'string' || !/^\d{8}$/.test(day)) return;
    if (day > start && day <= date) sessions.add(day);
  }
  if (sessions.size < 2200 || !sessions.has(date)) return;
  const prices = new Map<string, number>();
  for (const row of history) {
    if (!matches(row, index) || typeof row.tradeDate !== 'string') return;
    const day = row.tradeDate;
    if (!sessions.has(day)) continue;
    const pe = numberOf(row.peg);
    if (pe == null || pe <= 0 || prices.has(day)) return;
    prices.set(day, pe);
  }
  if (prices.size !== sessions.size || prices.get(date) !== current) return;
  return [...prices.values()].filter(value => value <= current).length / sessions.size * 100;
}

export async function valuationOf(index: string, load: (path: string) => Promise<unknown>): Promise<IndexValuationPayload | undefined> {
  if (!names.has(index)) return;
  const board = await load('data-service/indexValuation');
  if (!board || typeof board !== 'object' || !('indexValuations' in board) || !Array.isArray(board.indexValuations)
    || !('tradeDate' in board) || typeof board.tradeDate !== 'string') return;
  const date = board.tradeDate;
  const asOf = officialDate(date);
  const rows = board.indexValuations.filter(row => matches(row, index) && row.tradeDate === date);
  if (!asOf || rows.length !== 1) return;
  const row = rows[0]!;
  const peTtm = numberOf(row.peg), pb = numberOf(row.pb);
  if (peTtm == null || peTtm <= 0 || pb == null || pb <= 0) return;
  const calendar = await load('perf/index-perf-tradeDate?indexCode=' + index);
  const history = Array.isArray(calendar) ? await load('perf/indexCsiDsPe?indexCode=' + index) : undefined;
  const quantile = percentile(index, date, peTtm, calendar, history);
  const peTotal = numberOf(row.pe), dividend = numberOf(row.dp);
  return { market: 'cn', index, asOf, peTtm, pb,
    ...(peTotal != null && { peTotal }),
    ...(dividend != null && { dividendYieldTotalPercent: dividend }),
    ...(quantile != null && { peTtmPercentile10y: quantile }) };
}
