/**
 * A 股标的目录：新浪 `Market_Center.getHQNodeDataSimple` 的 `hs_a` 全量。
 *
 * 端点一次给一页；`num=6000` 足够覆盖沪深 A 股（实测约 1.6 MB）。只收
 * `sh`/`sz` 前缀 —— 北交所（`bj`）不在这个 history 的 symbol 判据里，混进来会
 * 变成「搜到但画不出」。
 *
 * @module dsh-invest-provider-sina/host/stock-catalog
 */

import type { CatalogFacet, SymbolRow } from 'dsh-invest';
import { SINA_REFERER, USER_AGENT } from '../shared/datasets.ts';
import { sinaStockAccepts } from '../shared/stock.ts';

/** 端点；测试/镜像可换。 */
const CATALOG_BASE = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeDataSimple';

/** 一页条数；`num` 给大了上游也一次回全。 */
const PAGE_SIZE = 6000;

/**
 * A 股目录切面。
 * @param base - 端点（测试注入）。
 * @returns 目录切面。
 */
export function sinaStockCatalogFacet(base: string = CATALOG_BASE): CatalogFacet {
  return {
    caps: { names: true, timeoutMs: 120_000, group: 'sina' },
    async list(_market, port) {
      const params = new URLSearchParams({
        page: '1',
        num: String(PAGE_SIZE),
        sort: 'symbol',
        asc: '1',
        node: 'hs_a',
        _s_r_a: 'setlen',
      });
      const response = await port.fetchJson(`${base}?${params.toString()}`, {
        headers: { 'user-agent': USER_AGENT, referer: SINA_REFERER },
      });
      if (response.status < 200 || response.status >= 300 || !Array.isArray(response.body)) {
        throw new Error(`新浪 A 股目录返回 HTTP ${response.status}。`);
      }
      const rows: SymbolRow[] = [];
      const seen = new Set<string>();
      for (const raw of response.body) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
        const row = raw as Record<string, unknown>;
        const symbol = typeof row['symbol'] === 'string' ? row['symbol'].trim().toLowerCase() : '';
        if (!sinaStockAccepts(symbol) || seen.has(symbol)) continue;
        seen.add(symbol);
        const name = typeof row['name'] === 'string' ? row['name'].trim() : '';
        rows.push({
          ticker: symbol,
          description: name === '' ? symbol : name,
          type: 'equity',
          mintick: 0.01,
        });
      }
      return rows;
    },
  };
}
