/**
 * 首页榜的载荷映射：TuShare 的列名与首页场景的字段不同时，在这个边界折一次。
 *
 * @module dsh-invest-provider-tushare/host/rankings
 */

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
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  if (!Array.isArray(rows)) return { rows: [] };
  const out: LhbRankRow[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
    const record = row as Record<string, unknown>;
    const ticker = tickerOf(record['ts_code']);
    const name = textOf(record['name']);
    const netBuy = number(record['net_amount']);
    if (ticker === undefined || name === undefined || netBuy === undefined) continue;
    const changePct = number(record['pct_change']);
    const reason = textOf(record['reason']);
    out.push({
      ticker,
      name,
      netBuy,
      ...(changePct === undefined ? {} : { changePct }),
      ...(reason === undefined ? {} : { reason }),
    });
  }
  return { rows: out };
}

/** `600519.SH` → `600519`；不认识的写法返回 undefined。 */
function tickerOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const code = value.split('.')[0]?.trim() ?? '';
  return /^\d{6}$/u.test(code) ? code : undefined;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/** 有限数（上游给数字或数字字符串）。 */
function number(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}
