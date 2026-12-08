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
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  const gainers: Array<Record<string, unknown>> = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
      const record = row as Record<string, unknown>;
      const code = typeof record['code'] === 'string' ? record['code'].trim() : '';
      const name = typeof record['name'] === 'string' ? record['name'].trim() : '';
      const price = record['price'];
      const changePct = record['changePct'];
      if (code === '' || name === ''
        || typeof price !== 'number' || !Number.isFinite(price)
        || typeof changePct !== 'number' || !Number.isFinite(changePct)) continue;
      gainers.push({ ticker: code, name, price, changePct });
    }
  }
  return {
    gainers,
    losers: [],
    netInflow: [],
    netOutflow: [],
    unavailable: ['losers', 'netInflow', 'netOutflow'],
  };
}

/** 资金流行 → 首页跌幅榜的 `{losers}`。 */
export function losersOf(data: unknown): { losers: readonly Record<string, unknown>[] } {
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  return { losers: Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [] };
}

/** 资金流行 → 首页净流出榜的 `{netOutflow}`。 */
export function netOutflowOf(data: unknown): { netOutflow: readonly Record<string, unknown>[] } {
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  return { netOutflow: Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [] };
}

/** 行业板块行 → 首页「行业热点」榜的 `{industry}`。 */
export function sectorIndustryOf(data: unknown): { industry: readonly Record<string, unknown>[]; unavailable: readonly string[] } {
  const rows = (data as { rows?: unknown } | null | undefined)?.rows;
  return {
    industry: Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [],
    unavailable: [],
  };
}
