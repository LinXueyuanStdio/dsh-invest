import type { DatasetProvider } from 'dsh-invest';
import { chains, companies, domestic, regionOf, type Listing } from './shared/chains.ts';

export interface Market {
  venues?(): readonly { id: string }[];
  catalog?(): { screen(sql: string, limit: number): { rows: Listing[] } } | undefined;
}

// The venue is part of identity. 2382.TW and 2382.HK, for example, are unrelated issuers.
export function candidates(symbol: string) {
  const region = regionOf(symbol),
    code = domestic(symbol) ? symbol.slice(2) : symbol.split('.')[0]!;
  const native = { jp: 'jpx', kr: 'krx', tw: 'twse', in: 'nse', cn: 'tencent', hk: '', eu: '', us: '' }[region];
  const ticker = domestic(symbol) ? code + (symbol.startsWith('sh') ? '.SS' : '.SZ') : symbol;
  const refs = [{ venue: 'yahoo.' + region, ticker }];
  if (native && !symbol.endsWith('.TWO')) refs.unshift({ venue: native, ticker: code });
  return refs;
}

export function catalogDataset(market: Market): DatasetProvider {
  return {
    id: 'industry:instruments',
    plugin: 'dsh-invest-app-industry-chain',
    title: { zh: '产业链标的目录', en: 'Chain instruments' },
    params: { chain: { type: 'string', description: 'Industry chain ID' } },
    cacheTtlMs: 30000,
    minIntervalMs: 30000,
    async read({ params }) {
      const chain = chains.find((c) => c.id === params['chain']);
      const catalog = market.catalog?.();
      if (!chain || !catalog) throw new Error('Catalog unavailable');
      const installed = market.venues?.();
      const refs = companies(chain).map((f) => ({ symbol: f.symbol, targets: candidates(f.symbol) }));
      // Only constants in the compiled process map reach SQL. Never interpolate request parameters.
      const targets = refs.flatMap((r) => r.targets);
      const values = (key: 'venue' | 'ticker') =>
        [...new Set(targets.map((t) => "'" + t[key].replaceAll("'", "''") + "'"))].join(',');
      const result = catalog.screen(
        "SELECT venue, ticker, market, name, status FROM screen_instrument WHERE market='stock' AND asset_class='equity' AND venue IN (" +
          values('venue') +
          ') AND ticker IN (' +
          values('ticker') +
          ')',
        2000,
      );
      const listings: Record<string, Listing> = {};
      for (const { symbol, targets } of refs) {
        for (const ref of targets) {
          if (installed && !installed.some((v) => v.id === ref.venue)) continue;
          const hit = result.rows.find(
            (r) => r.market === 'stock' && r.ticker === ref.ticker && r.venue === ref.venue,
          );
          if (hit) {
            listings[symbol] = hit;
            break;
          }
        }
      }
      return { chain: chain.id, listings };
    },
  };
}
