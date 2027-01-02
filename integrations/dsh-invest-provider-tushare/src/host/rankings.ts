/**
 * 首页榜的载荷映射：TuShare 的列名与首页场景的字段不同时，在这个边界折一次。
 *
 * @module dsh-invest-provider-tushare/host/rankings
 */

import { TushareError } from './errors.ts';
import { isRecord, lenientNumberOf, textOf } from './parse.ts';
import { bareCodeOf } from './symbol.ts';

/* 两个榜单都允许空数组，缺少 rows 或整表损坏时必须让核心回退。 */
export function rankingRowsOf(data: unknown): Record<string, unknown>[] {
  if (!isRecord(data) || !Array.isArray(data.rows)) {
    throw new TushareError('upstream-error', 'TuShare 榜单缺少 rows 数组');
  }
  const rows = data.rows.filter(isRecord);
  if (data.rows.length && !rows.length) throw new TushareError('upstream-error', 'TuShare 榜单无有效记录');
  return rows;
}

/** 首页龙虎榜的一行。 */
export interface LhbRankRow {
  readonly ticker: string;
  readonly name: string;
  readonly netBuy: number;
  readonly changePct?: number;
  readonly reason?: string;
}

/**
 * `tushare:top-list` → 首页龙虎榜的 `rows`。
 * @param data - dataset 载荷（`{ rows }`，行键是上游字段名）。
 * @returns 缺代码、名称或净额的行已丢弃。
 */
export function lhbRowsOf(data: unknown): { rows: readonly LhbRankRow[] } {
  const rows = rankingRowsOf(data);
  const out: LhbRankRow[] = [];
  for (const record of rows) {
    const ticker = bareCodeOf(record['ts_code']);
    const name = textOf(record['name']);
    const netBuy = lenientNumberOf(record['net_amount']);
    if (ticker === undefined || name === undefined || netBuy === undefined) continue;
    const changePct = lenientNumberOf(record['pct_change']);
    const reason = textOf(record['reason']);
    out.push({
      ticker,
      name,
      netBuy,
      ...(changePct === undefined ? {} : { changePct }),
      ...(reason === undefined ? {} : { reason }),
    });
  }
  if (rows.length && !out.length) throw new TushareError('upstream-error', 'TuShare 龙虎榜无有效行');
  return { rows: out };
}
