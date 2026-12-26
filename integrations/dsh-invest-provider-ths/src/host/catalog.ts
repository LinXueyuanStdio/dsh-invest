import type { CatalogFacet, EgressPort, SymbolRow, VenueManifest } from 'dsh-invest';
import { ApiError, malformed, type Row, type ThsClient } from './api-client.ts';
import { items } from './api-datasets.ts';
import { historyOf, quotesOf, snapshotOf } from './prices.ts';
import { dailyLake } from './lake.ts';
import holidays from '../shared/holidays.json' with { type: 'json' };

const exchanges = [
  ['SH', '沪市', 'Shanghai', '600519'],
  ['SZ', '深市', 'Shenzhen', '000001'],
  ['BJ', '北交所', 'Beijing', '920982'],
] as const;

export function stockCode(raw: string): string | undefined {
  const match = /^(\d{6})(?:\.(SH|SZ|BJ))?$/u.exec(raw.trim().toUpperCase());
  if (!match) return undefined;
  const code = match[1]!;
  const exchange = /^(?:4|8|92)/u.test(code) ? 'BJ' : /^6/u.test(code) ? 'SH' : /^[03]/u.test(code) ? 'SZ' : undefined;
  if (!exchange || (match[2] && exchange !== match[2])) return undefined;
  return code + '.' + exchange;
}

export interface Market {
  id: string;
  family: 'stock' | 'etf';
  asset: 'equity' | 'index' | 'etf';
  codes: string;
  fullCode(raw: string): string | undefined;
  ticker(row: Row): string | undefined;
}

export async function instruments(client: ThsClient, port: EgressPort, market: Market) {
  const rows = new Map<string, Row>();
  const limit = 1000;
  // A broken upstream ignoring offset must not cause unbounded traffic.
  for (let offset = 0; offset < 100_000; offset += limit) {
    const batch = items(await client.get(port, '/api/meta/tickers/list', { asset_type: market.codes, limit, offset }));
    for (const row of batch) {
      if (row.asset_type !== market.codes || typeof row.name !== 'string' || !row.name.trim()) continue;
      const ticker = market.ticker(row);
      if (ticker && market.fullCode(ticker) === row.thscode) rows.set(ticker, row);
    }
    if (batch.length < limit) {
      if (!rows.size) malformed();
      return rows;
    }
  }
  return malformed();
}

function catalog(client: ThsClient, market: Market): CatalogFacet {
  return {
    caps: { names: true, markets: [market.family] },
    classifyError: error => error instanceof ApiError ? error.code : undefined,
    async list(family, port) {
      if (family !== market.family) throw new ApiError('not-covered', 'Unsupported THS market');
      const now = new Date(Date.now() + 28_800_000).toISOString().slice(0, 10);
      const result: SymbolRow[] = [];
      for (const [ticker, row] of await instruments(client, port, market)) {
        const ended = typeof row.end_date === 'string' && row.end_date < now;
        result.push({
          ticker, description: String(row.name), type: market.asset === 'equity' ? 'stock' : market.asset,
          mintick: market.asset === 'etf' ? 0.001 : 0.01,
          ...(ended ? { status: 'delisted' } : {}),
        });
      }
      return result;
    },
  };
}

export function manifests(client: ThsClient): VenueManifest[] {
  return exchanges.map(([exchange, zh, en, ticker], i) => {
    const market: Market = {
      id: 'ths.' + exchange.toLowerCase() + '.stock', family: 'stock', asset: 'equity', codes: 'a-share',
      fullCode(raw) {
        const code = stockCode(raw);
        return code?.endsWith('.' + exchange) ? code : undefined;
      },
      ticker: row => row.exchange === exchange && typeof row.ticker === 'string' ? row.ticker : undefined,
    };
    const history = historyOf(client, market);
    const display = { zh: '同花顺金融数据 · ' + zh, en: 'HiThink · ' + en };
    return {
      id: market.id, display, order: 60 + i, requiresApiKey: true,
      assetClass: market.asset, marketType: 'stock', defaultMarket: market.family,
      defaultInstrument: { ticker, region: 'cn', market: market.family },
      markets: [{
        family: market.family, display, symbols: { matches: raw => !!market.fullCode(raw) },
        clock: { timezone: 'Asia/Shanghai', holidays,
          sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }] },
      }],
      facets: {
        catalog: catalog(client, market), history,
        lake: dailyLake(market, history, port => instruments(client, port, market)),
        quote: quotesOf(client, market), snapshot: snapshotOf(client, market),
      },
    };
  });
}
