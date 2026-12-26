/**
 * 目录切面：`/v3/reference/tickers` 的游标翻页（股票 / 指数 / 外汇 / 加密），
 * 以及期货和期权合约目录。
 *
 * 免费档每个资产类别 5 次/分钟，一个目录十几页要几分钟 —— 目录的 caps 里给了
 * 足够长的 `timeoutMs`，令牌闸在目录翻页时只占 `limit - 1` 个名额，给交互行情
 * 留一枪。
 */

import type { CatalogFacet, EgressPort, MarketKey, SymbolRow } from 'dsh-invest';
import { CATALOG_MAX_PAGES, CATALOG_PAGE_LIMIT } from '../shared/descriptor.ts';
import { massiveOptionSymbolOf } from './symbols.ts';
import type { MassiveAuthOptions } from './auth.ts';
import type { MassiveBucket, TokenGate } from './gate.ts';
import { MassiveError, classifyMassiveError, endpoint, callMassive } from './http.ts';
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

type CatalogOptions = Pick<MassiveCatalogOptions, 'auth' | 'gate' | 'base' | 'timeoutMs'>;

/** 只取游标，在原路径上重建下一页。禁止把认证头转给 next_url 指向的任意主机。 */
function pagedCatalog(
  options: CatalogOptions,
  bucket: MassiveBucket,
  firstPages: readonly string[],
  parse: (body: unknown) => readonly SymbolRow[],
): CatalogFacet {
  return {
    caps: { names: true, timeoutMs: options.timeoutMs ?? CATALOG_TIMEOUT_MS },
    async list(_market: MarketKey, port: EgressPort) {
      const rows = new Map<string, SymbolRow>();
      for (const first of firstPages) {
        const visited = new Set<string>();
        let url = first;
        for (;;) {
          if (visited.has(url) || visited.size >= CATALOG_MAX_PAGES) {
            throw new MassiveError('upstream', 'Massive 目录分页重复或超出上限。');
          }
          visited.add(url);
          const body = await callMassive({
            fetch: port.fetchJson, url, auth: options.auth, gate: options.gate, bucket, kind: 'catalog',
          });
          for (const row of parse(body)) {
            if (!rows.has(row.ticker)) rows.set(row.ticker, row);
          }
          const next = textOf(recordOf(body)?.['next_url']);
          if (!next) break;
          const cursor = new URL(next, first).searchParams.get('cursor');
          if (!cursor) throw new MassiveError('upstream', 'Massive 目录下一页缺少游标。');
          const page = new URL(first);
          page.search = new URLSearchParams({ cursor }).toString();
          url = page.href;
        }
      }
      return [...rows.values()];
    },
    classifyError(error) {
      if (error instanceof MassiveError) {
        if (error.code === 'missing-key') return 'unconfigured';
        if (error.code === 'unauthorized' || error.code === 'forbidden') return error.code;
      }
      return classifyMassiveError(error);
    },
  };
}

export function massiveCatalogFacet(options: MassiveCatalogOptions): CatalogFacet {
  const first = endpoint('/v3/reference/tickers', {
    market: options.market, active: true, limit: CATALOG_PAGE_LIMIT, sort: 'ticker', order: 'asc',
  }, options.base);
  return pagedCatalog(options, options.bucket, [first], (body) => symbolRowsOf(body, options.rowType, options.accept));
}

/** 仅索引指定标的的在市合约，避免刷新目录时扫描整个 OPRA。 */
export function massiveOptionsCatalogFacet(options: CatalogOptions, underlyings: readonly string[]): CatalogFacet {
  const pages = underlyings.map((underlying) => endpoint('/v3/reference/options/contracts', {
    underlying_ticker: underlying, expired: false, limit: CATALOG_PAGE_LIMIT,
  }, options.base));
  return pagedCatalog(options, 'options', pages, (body) => resultsOf(body).flatMap((raw) => {
    const row = recordOf(raw);
    const ticker = massiveOptionSymbolOf(textOf(row?.['ticker']) ?? '');
    if (!ticker || !row) return [];
    const description = [row['underlying_ticker'], row['expiration_date'], row['contract_type'], row['strike_price']]
      .filter((value) => typeof value === 'string' || typeof value === 'number').join(' ');
    return [{ ticker, type: 'option', description: description || ticker }];
  }));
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
export function massiveFuturesCatalogFacet(options: CatalogOptions & Pick<MassiveCatalogOptions, 'accept'>): CatalogFacet {
  const first = endpoint('/futures/v1/contracts', { active: true, limit: CATALOG_PAGE_LIMIT }, options.base);
  return pagedCatalog(options, 'futures', [first], (body) => parseFuturesContracts(body, options.accept)
    .filter((row) => row.active)
    .map(({ ticker, description }) => ({ ticker, description, type: 'future' })));
}
