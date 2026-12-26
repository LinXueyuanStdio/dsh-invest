/**
 * 目录切面：`/v3/reference/tickers` 的游标翻页（股票 / 指数 / 外汇 / 加密），
 * 以及 `/futures/v1/contracts` 的期货合约目录。
 *
 * 免费档每个资产类别 5 次/分钟，一个目录十几页要几分钟 —— 目录的 caps 里给了
 * 足够长的 `timeoutMs`，令牌闸在目录翻页时只占 `limit - 1` 个名额，给交互行情
 * 留一枪。
 */

import type { CatalogFacet, EgressPort, MarketKey, SymbolRow } from 'dsh-invest';
import type { MassiveAuthOptions } from './auth.ts';
import type { MassiveBucket, TokenGate } from './gate.ts';
import { classifyMassiveError, endpoint, callMassive } from './http.ts';
import { numberOf, recordOf, resultsOf, textOf } from './parse.ts';

export type MassiveTickerMarket = 'stocks' | 'indices' | 'fx' | 'crypto';

export interface MassiveCatalogOptions {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly bucket: MassiveBucket;
  readonly market: MassiveTickerMarket;
  readonly rowType: string;
  readonly accept: (ticker: string) => boolean;
  readonly timeoutMs?: number;
}

/** 目录读取默认超时：免费档翻十几页要几分钟。 */
export const CATALOG_TIMEOUT_MS = 900_000;

function symbolRowsOf(body: unknown, rowType: string, accept: (ticker: string) => boolean): SymbolRow[] {
  const rows: SymbolRow[] = [];
  for (const raw of resultsOf(body)) {
    const row = recordOf(raw);
    if (row === undefined) continue;
    const ticker = textOf(row['ticker']);
    if (ticker === undefined || !accept(ticker)) continue;
    const name = textOf(row['name']);
    const marketCap = numberOf(row['market_cap']);
    rows.push({
      ticker,
      ...(name === undefined ? {} : { description: name }),
      type: rowType,
      ...(marketCap === undefined ? {} : { marketCap }),
    });
  }
  return rows;
}

/**
 * 造一个通用证券目录（股票 / 指数 / 外汇 / 加密共用 `v3/reference/tickers`）。
 * @param options - 认证、令牌闸、市场过滤与标的文法。
 * @returns 目录切面。
 */
export function massiveCatalogFacet(options: MassiveCatalogOptions): CatalogFacet {
  return {
    caps: { names: true, timeoutMs: options.timeoutMs ?? CATALOG_TIMEOUT_MS },
    async list(_market: MarketKey, port: EgressPort): Promise<readonly SymbolRow[]> {
      const first = endpoint('/v3/reference/tickers', {
        market: options.market,
        active: 'true',
        limit: 1000,
        sort: 'ticker',
        order: 'asc',
      }, options.base);
      const seen = new Set<string>();
      const rows: SymbolRow[] = [];
      let url: string | undefined = first;
      let pages = 0;
      while (url !== undefined && pages < 100) {
        pages += 1;
        const body = await callMassive({
          fetch: port.fetchJson,
          url,
          auth: options.auth,
          bucket: options.bucket,
          kind: 'catalog',
          ...(options.gate === undefined ? {} : { gate: options.gate }),
        });
        for (const row of symbolRowsOf(body, options.rowType, options.accept)) {
          if (seen.has(row.ticker)) continue;
          seen.add(row.ticker);
          rows.push(row);
        }
        const next = recordOf(body)?.['next_url'];
        url = typeof next === 'string' && next !== '' ? next : undefined;
      }
      return rows;
    },
    classifyError: classifyMassiveError,
  };
}

/** 期货目录的一行（`/futures/v1/contracts`）。 */
export interface FuturesContractRow {
  readonly ticker: string;
  readonly description?: string;
  readonly active: boolean;
  readonly productCode?: string;
  readonly tradingVenue?: string;
  readonly lastTradeDate?: string;
}

/** 解析期货合约目录的一页。 */
export function parseFuturesContracts(body: unknown, accept: (ticker: string) => boolean): FuturesContractRow[] {
  const rows: FuturesContractRow[] = [];
  for (const raw of resultsOf(body)) {
    const row = recordOf(raw);
    if (row === undefined) continue;
    const ticker = textOf(row['ticker']);
    if (ticker === undefined || !accept(ticker)) continue;
    const name = textOf(row['name']);
    const productCode = textOf(row['product_code']);
    rows.push({
      ticker,
      ...(name === undefined ? {} : { description: name }),
      active: row['active'] === true,
      ...(productCode === undefined ? {} : { productCode }),
      ...(textOf(row['trading_venue']) === undefined ? {} : { tradingVenue: textOf(row['trading_venue'])! }),
      ...(textOf(row['last_trade_date']) === undefined ? {} : { lastTradeDate: textOf(row['last_trade_date'])! }),
    });
  }
  return rows;
}

/** 期货合约目录切面。 */
export function massiveFuturesCatalogFacet(options: {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly accept: (ticker: string) => boolean;
  readonly timeoutMs?: number;
}): CatalogFacet {
  return {
    caps: { names: true, timeoutMs: options.timeoutMs ?? CATALOG_TIMEOUT_MS },
    async list(_market: MarketKey, port: EgressPort): Promise<readonly SymbolRow[]> {
      let url: string | undefined = endpoint('/futures/v1/contracts', {
        active: 'true',
        limit: 1000,
      }, options.base);
      const seen = new Set<string>();
      const rows: SymbolRow[] = [];
      let pages = 0;
      while (url !== undefined && pages < 100) {
        pages += 1;
        const body = await callMassive({
          fetch: port.fetchJson,
          url,
          auth: options.auth,
          bucket: 'futures',
          kind: 'catalog',
          ...(options.gate === undefined ? {} : { gate: options.gate }),
        });
        for (const row of parseFuturesContracts(body, options.accept)) {
          if (!row.active || seen.has(row.ticker)) continue;
          seen.add(row.ticker);
          rows.push({
            ticker: row.ticker,
            ...(row.description === undefined ? {} : { description: row.description }),
            type: 'future',
          });
        }
        const next = recordOf(body)?.['next_url'];
        url = typeof next === 'string' && next !== '' ? next : undefined;
      }
      return rows;
    },
    classifyError: classifyMassiveError,
  };
}
