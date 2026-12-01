/**
 * 首页 A 股涨幅榜的载荷映射：新浪列表给 `code`/`amount`，首页条目读 `ticker`/`turnover`。
 *
 * @module dsh-invest-provider-sina/host/rankings
 */

/**
 * `sina:a-share-movers` → 首页涨幅榜的行。
 * @param data - dataset 载荷。
 * @returns 没有 `code` 的行已丢弃。
 */
export function aShareGainersOf(data: unknown): { rows: readonly Record<string, unknown>[] } {
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  if (!Array.isArray(rows)) return { rows: [] };
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
    const record = row as Record<string, unknown>;
    const code = typeof record['code'] === 'string' ? record['code'].trim() : '';
    if (code === '') continue;
    out.push({
      ...record,
      ticker: code,
      turnover: record['amount'],
    });
  }
  return { rows: out };
}
