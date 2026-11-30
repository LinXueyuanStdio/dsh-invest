/**
 * Yahoo 三个 venue 的静态标的目录。
 *
 * Yahoo 的图表接口只回答「这个符号的 K 线」，没有可用的目录端点，所以这里是一份
 * 写死的全量名单（生成在 `seed.generated.ts`）。它只决定选择器里能搜到哪些标的，
 * 不影响 K 线（手写 `VENUE:TICKER` 仍然通）。名单更新时重新生成那个文件。
 *
 * 行里的 ticker 一律是 Yahoo 自己的写法（`BRK-B` / `0700.HK` / `600519.SS`），
 * 与 `symbols.matches` 用的是同一套语法。
 *
 * @module dsh-invest-provider-yahoo/host/static-catalog
 */

import type { CatalogFacet, SymbolRow } from 'dsh-invest';
import { CN_SEED, HK_SEED, US_SEED } from './seed.generated.ts';
import type { YahooMarket } from '../shared/descriptor.ts';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

const SEEDS: Readonly<Record<YahooMarket, readonly StaticSymbol[]>> = {
  us: US_SEED,
  hk: HK_SEED,
  cn: CN_SEED,
};

/**
 * 造某个市场的静态目录切面。
 * @param market - 这个 venue 的市场。
 * @returns `CatalogFacet`；`list` 只投影种子，不发请求。
 */
export function yahooCatalogFacet(market: YahooMarket): CatalogFacet {
  const rows: readonly SymbolRow[] = SEEDS[market].map(({ ticker, description, type }) => ({
    ticker,
    description,
    type,
  }));

  return {
    caps: { names: true, static: true },
    async list(_market, _port): Promise<readonly SymbolRow[]> {
      return rows;
    },
  };
}
