import type { CatalogPage, CatalogSearchQuery, DatasetProvider, InvestReadsService } from 'dsh-invest';
import { maps, companies, domestic, regionOf, type Chain, type Listing } from './shared/chains.ts';
import { classify, indices, phrases, mainlandSymbol, topicOf } from './discovery.ts';
import type { Candidate, Universe } from './shared/discovery.ts';

export interface Market {
  venues?(): readonly { id: string }[];
  catalog?():
    | { search(query: CatalogSearchQuery): Pick<CatalogPage, 'rows' | 'revision' | 'nextCursor' | 'staleSlots'> }
    | undefined;
}

const chinaSuffix = new Map([['sh', '.SS'], ['sz', '.SZ']]);

export function candidates(symbol: string) {
  const region = regionOf(symbol),
    code = domestic(symbol) ? symbol.slice(2) : symbol.split('.')[0]!;
  const native = { jp: 'jpx', kr: 'krx', tw: 'twse', in: 'nse', cn: 'tencent', hk: '', eu: '', us: '' }[region];
  const suffix = region === 'cn' ? chinaSuffix.get(symbol.slice(0, 2)) : '';
  const ticker = region === 'cn' ? code + (suffix ?? '') : symbol;
  const refs: { venue: string; ticker: string }[] = suffix === undefined
    ? []
    : [{ venue: 'yahoo.' + region, ticker }];
  if (native && !symbol.endsWith('.TWO')) refs.unshift({ venue: native, ticker: code });
  if (region === 'us')
    refs.push(
      { venue: 'finnhub', ticker },
      { venue: 'longbridge', ticker: ticker + '.US' },
      { venue: 'fmp', ticker },
    );
  if (region === 'cn') refs.push({ venue: 'tushare.' + symbol.slice(0, 2) + '.stock', ticker: code });
  return refs;
}
const allowed = [
  'finnhub',
  'longbridge',
  'fmp',
  'krx',
  'jpx',
  'twse',
  'nse',
  'tencent',
  'tushare.sh.stock',
  'tushare.sz.stock',
  'tushare.bj.stock',
  'yahoo.us',
  'yahoo.hk',
  'yahoo.eu',
  'yahoo.tw',
  'yahoo.kr',
  'yahoo.jp',
  'yahoo.in',
];
const filters = { classes: ['equity'], market: 'stock' } as const;
function directory(market: Market) {
  const catalog = market.catalog?.();
  if (!catalog?.search) throw new Error('Catalog search unavailable');
  const ids = market.venues?.().map((v) => v.id);
  const installed = (v: string) => !ids || ids.includes(v);
  const search = (query: CatalogSearchQuery) =>
    catalog.search({ ...filters, ...query, venues: query.venues?.filter(installed), limit: 2000 });
  function resolve(symbols: string[]) {
    const refs = symbols.map((symbol) => ({ symbol, targets: candidates(symbol) }));
    const targets = refs.flatMap((r) => r.targets);
    const listings: Record<string, Listing> = {};
    if (!targets.length) return listings;
    const page = search({
      q: '',
      venues: [...new Set(targets.map((t) => t.venue))],
      tickers: [...new Set(targets.map((t) => t.ticker))],
    });
    const rows = new Map(page.rows.map((r) => [r.venue + ':' + r.ticker, r]));
    for (const { symbol, targets } of refs)
      for (const ref of targets) {
        const row = rows.get(ref.venue + ':' + ref.ticker);
        if (!row || row.market !== 'stock' || !installed(row.venue)) continue;
        const { venue, ticker, market, name, status, industry, products, industryCode, exchange, aliases, isin } =
          row;
        listings[symbol] = {
          venue,
          ticker,
          market,
          name,
          status,
          industry,
          products,
          industryCode,
          exchange,
          aliases,
          isin,
        };
        break;
      }
    return listings;
  }
  return { search, resolve };
}
export function catalogDataset(market: Market): DatasetProvider {
  return {
    id: 'industry:instruments',
    plugin: 'dsh-invest-app-industry-chain',
    title: { zh: '产业链标的目录', en: 'Chain instruments' },
    params: { chain: { type: 'string', description: 'Industry chain ID' } },
    cacheTtlMs: 30000,
    minIntervalMs: 30000,
    maxBytes: 2 * 1024 * 1024,
    async read({ params }) {
      const chain = maps.find((c) => c.id === params.chain);
      if (!chain) throw new Error('Unknown chain');
      return discover(market, chain);
    },
  };
}

export function discover(market: Market, chain: Chain): Universe {
  const { search, resolve } = directory(market);
  const listings = resolve(companies(chain).map((f) => f.symbol));
  const [q, ...alternatives] = phrases(chain);
  const queries: CatalogSearchQuery[] = [{ q: q!, alternatives, venues: allowed }];
  if (topicOf(chain) === 'semiconductor') queries.push({ q: '', venues: ['twse'], industryCode: '24' });
  const found = new Map<string, Candidate>();
  let revision = 0,
    truncated = false;
  for (const query of queries) {
    let cursor: string | undefined;
    do {
      const page = search({ ...query, cursor });
      revision = page.revision;
      for (const row of page.rows) {
        const c = classify(chain, row);
        if (!c) continue;
        if (page.staleSlots.includes(row.venue + ':' + row.market)) c.stale = true;
        const prev = found.get(c.symbol);
        if (!prev || row.products || (!prev.listing.industry && row.industry) || row.venue === 'twse')
          found.set(c.symbol, c);
      }
      cursor = page.nextCursor;
      if (found.size >= 1600) {
        truncated ||= !!cursor || found.size > 1600;
        break;
      }
    } while (cursor);
  }
  return {
    chain: chain.id,
    listings,
    found: [...found.values()].slice(0, 1600),
    revision,
    truncated,
  } satisfies Universe;
}

// 行业指数按日更新。独立于本地检索订阅，网络超时不阻塞目录。
export function basketDataset(market: Market, reads: Pick<InvestReadsService, 'dataset'>): DatasetProvider {
  return {
    id: 'industry:constituents',
    plugin: 'dsh-invest-app-industry-chain',
    title: { zh: '产业指数成分', en: 'Sector constituents' },
    params: { chain: { type: 'string', description: 'Topic' } },
    minIntervalMs: 21600000,
    cacheTtlMs: 21600000,
    readTimeoutMs: 18000,
    async read({ params, signal, workspace }) {
      const chain = String(params.chain);
      const codes = Object.hasOwn(indices, chain) ? indices[chain] : undefined;
      if (!codes) throw new Error('Invalid topic');
      const results = await Promise.allSettled(
        codes.map((index) => reads.dataset('cnindex:csi-constituents', { index }, { workspace, signal })),
      );
      const entries = new Map<string, { codes: string[]; date: string; stale: boolean }>();
      const missing: string[] = [];
      for (const [i, r] of results.entries()) {
        const index = codes[i]!;
        if (r.status === 'rejected' || !r.value.ok) {
          missing.push(index);
          continue;
        }
        const b = r.value.data as { index: string; rows?: { code: string; exchange?: string }[]; asOf: string };
        if (b?.index !== index || !Array.isArray(b.rows)) {
          missing.push(index);
          continue;
        }
        for (const { code, exchange } of b.rows) {
          const symbol = mainlandSymbol(code, exchange);
          if (!symbol) continue;
          const entry = entries.get(symbol) ?? { codes: [], date: b.asOf, stale: false };
          entry.codes.push(index);
          entry.stale ||= !!r.value.stale;
          if (entry.date !== b.asOf) entry.date = '';
          entries.set(symbol, entry);
        }
      }
      if (missing.length === codes.length) throw new Error('Constituents unavailable');
      const listings = directory(market).resolve([...entries.keys()]);
      const found: Candidate[] = [];
      for (const [symbol, info] of entries) {
        const listing = listings[symbol];
        if (listing && listing.status !== 'delisted')
          found.push({
            symbol,
            listing,
            index: info.codes.join(' · '),
            date: info.date,
            stale: info.stale,
            matches: [],
          });
      }
      return { chain, found, missing };
    },
  };
}
