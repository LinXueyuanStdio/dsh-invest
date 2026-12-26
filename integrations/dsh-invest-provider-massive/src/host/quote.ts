/** 批量报价与全市场快照共用解析。无快照权限时用最近两根日线。 */
import type { QuoteFacet, QuoteRow, QuoteTarget, SnapshotFacet, SnapshotTicker } from 'dsh-invest';
import type { MassiveAuthOptions } from './auth.ts';
import { resolveKey } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { aggregateUrl, futuresAggregateUrl } from './history.ts';
import { callMassive, classifyMassiveError, endpoint, MassiveError, requestJson, tokenlessError } from './http.ts';
import { aggsBars, futuresBars, numberOf, recordOf, resultsOf, textOf } from './parse.ts';
import { instruments, type MassiveInstrumentKind } from './symbols.ts';

export const QUOTE_BATCH = 50;
const DAY = 86_400_000;
type Price = Omit<QuoteRow, keyof QuoteTarget>;
const EXTRA_FIELDS = ['open', 'high', 'low'] as const;

function requestedCells(fields: readonly string[], raw?: Record<string, unknown>): QuoteRow['cells'] {
  const cells: Record<string, number> = {};
  for (const field of EXTRA_FIELDS) {
    if (!fields.includes(field)) continue;
    const value = numberOf(raw?.[field] ?? raw?.[field[0]!]);
    if (value !== undefined) cells[field] = value;
  }
  return Object.keys(cells).length ? cells : undefined;
}

type QuoteOptions = {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly now?: () => number;
};

export const fullMarketPaths = {
  stock: '/v2/snapshot/locale/us/markets/stocks',
  fx: '/v2/snapshot/locale/global/markets/forex',
  crypto: '/v2/snapshot/locale/global/markets/crypto',
} as const;

function priceOf(price: number | undefined, timestamp: number | undefined, fields: Partial<Price>): Price | undefined {
  if (price === undefined || price <= 0 || timestamp === undefined || timestamp <= 0) return undefined;
  const prevClose = fields.prevClose;
  const chg = prevClose !== undefined && prevClose > 0 ? price - prevClose : undefined;
  return {
    price,
    // 美股 / 指数 / 期权返回纳秒，货币和期货 last_minute 返回毫秒。
    timestamp: timestamp >= 1e17 ? Math.floor(timestamp / 1e6) : timestamp,
    ...(prevClose && prevClose > 0 ? { prevClose } : {}),
    chg: fields.chg ?? chg,
    pct: fields.pct ?? (chg !== undefined && prevClose ? chg / prevClose * 100 : undefined),
    volume: fields.volume,
    amount: fields.amount,
    ...(fields.cells ? { cells: fields.cells } : {}),
  };
}

export function quoteOfSnapshot(raw: unknown, fields: readonly string[] = []): Price | undefined {
  const row = recordOf(raw);
  if (!row || row['error']) return undefined;
  const day = recordOf(row['day']);
  const session = recordOf(row['session']);
  const trade = recordOf(row['lastTrade'] ?? row['last_trade']);
  const minute = recordOf(row['min'] ?? row['last_minute']);
  const quote = recordOf(row['lastQuote']);
  const bid = numberOf(quote?.['b']);
  const ask = numberOf(quote?.['a']);
  const mid = bid && ask && bid > 0 && ask > 0 ? (bid + ask) / 2 : undefined;
  const price = numberOf(row['value']) ?? numberOf(trade?.['p'] ?? trade?.['price']) ?? mid
    ?? numberOf(minute?.['c'] ?? minute?.['close']) ?? numberOf(day?.['c'] ?? session?.['close']);
  const timestamp = numberOf(row['updated'] ?? row['last_updated'] ?? trade?.['t'] ?? trade?.['sip_timestamp']
    ?? trade?.['last_updated'] ?? quote?.['t'] ?? minute?.['t'] ?? minute?.['last_updated'] ?? session?.['last_updated']);
  const volume = numberOf(day?.['v'] ?? session?.['volume']);
  const vw = numberOf(day?.['vw'] ?? session?.['vwap']);
  return priceOf(price, timestamp, {
    prevClose: numberOf(recordOf(row['prevDay'])?.['c'] ?? session?.['previous_close'] ?? session?.['previous_settlement']),
    pct: numberOf(row['todaysChangePerc'] ?? session?.['change_percent']),
    chg: numberOf(row['todaysChange'] ?? session?.['change']),
    volume,
    amount: volume !== undefined && vw ? volume * vw : undefined,
    cells: requestedCells(fields, day ?? session),
  });
}

export function quoteOfDailyBars(body: unknown, futures = false, fields: readonly string[] = []): Price | undefined {
  const bars = (futures ? futuresBars : aggsBars)(body, '1d').filter((bar) => bar.close > 0);
  const last = bars.at(-1);
  return last && priceOf(last.close, last.eventTime, {
    prevClose: bars.at(-2)?.close, volume: last.volume, amount: last.amount,
    cells: requestedCells(fields, { open: last.open, high: last.high, low: last.low }),
  });
}

function snapshotRows(body: unknown, kind: MassiveInstrumentKind, fields?: readonly string[]) {
  const tickers = recordOf(body)?.['tickers'];
  const rows = new Map<string, { raw: Record<string, unknown>; quote: Price }>();
  for (const value of Array.isArray(tickers) ? tickers : resultsOf(body)) {
    const raw = recordOf(value);
    const ticker = instruments[kind].symbol(textOf(raw?.['ticker']) ?? '');
    const quote = quoteOfSnapshot(raw, fields);
    if (raw && ticker && quote) rows.set(ticker, { raw, quote });
  }
  return rows;
}

function snapshotUrl(kind: MassiveInstrumentKind, symbols: readonly string[], base?: string): string {
  const tickers = symbols.join(',');
  if (kind === 'stock' || kind === 'fx' || kind === 'crypto') {
    return endpoint(`${fullMarketPaths[kind]}/tickers`, { tickers }, base);
  }
  const path = { futures: '/futures/v1/snapshot', index: '/v3/snapshot/indices', option: '/v3/snapshot' }[kind];
  return endpoint(path, { 'ticker.any_of': tickers, limit: symbols.length }, base);
}

/** 仅在有单次全市场接口的市场声明，不能把游标第一页当成全市场。 */
export function massiveSnapshotFacet(options: QuoteOptions, kind: keyof typeof fullMarketPaths): SnapshotFacet {
  const { bucket, market } = instruments[kind];
  return {
    caps: { markets: [market] },
    async read(port) {
      const body = await callMassive({
        ...options, fetch: port.fetchJson, bucket, url: endpoint(`${fullMarketPaths[kind]}/tickers`, {}, options.base),
      });
      const tickers: SnapshotTicker[] = [];
      for (const [ticker, { raw, quote }] of snapshotRows(body, kind)) {
        const day = recordOf(raw['day']);
        tickers.push({
          ticker, price: quote.price, prevClose: quote.prevClose, changePct: quote.pct,
          volume: quote.volume, quoteVolume: quote.amount,
          open: numberOf(day?.['o']), high: numberOf(day?.['h']), low: numberOf(day?.['l']),
        });
      }
      return { tickers, asOf: (options.now ?? Date.now)() };
    },
    classifyError: classifyMassiveError,
  };
}

export function massiveQuoteFacet(options: QuoteOptions, kind: MassiveInstrumentKind = 'stock'): QuoteFacet {
  const now = options.now ?? Date.now;
  const { market, symbol, bucket } = instruments[kind];
  return {
    caps: { markets: [market], batch: QUOTE_BATCH, fields: EXTRA_FIELDS },
    async quote(targets, port, read) {
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      const covered = targets.slice(0, QUOTE_BATCH).map((target) => ({ target, ticker: symbol(target.ticker) }));
      const symbols = [...new Set(covered.flatMap(({ ticker }) => ticker ? [ticker] : []))];
      if (!symbols.length) return { rows, missing: targets, asOf: now() };
      const key = await resolveKey(options.auth);
      if (!key) throw tokenlessError();
      const request = (url: string) => requestJson({ fetch: port.fetchJson, key, bucket, gate: options.gate, url });
      const prices = new Map<string, Price>();
      try {
        const body = await request(snapshotUrl(kind, symbols, options.base));
        for (const [ticker, { quote }] of snapshotRows(body, kind, read?.fields)) prices.set(ticker, quote);
      } catch (error) {
        if (!(error instanceof MassiveError) || error.code !== 'forbidden') throw error;
      }

      const to = now();
      for (const ticker of symbols) {
        if (prices.has(ticker)) continue;
        const range = { ticker, timeframe: '1d', from: to - 14 * DAY, to, limit: 2, base: options.base } as const;
        try {
          const url = kind === 'futures' ? futuresAggregateUrl(range) : aggregateUrl({ ...range, adjusted: false });
          const price = quoteOfDailyBars(await request(url), kind === 'futures', read?.fields);
          if (price) prices.set(ticker, price);
        } catch (error) {
          const code = classifyMassiveError(error);
          if (code === 'rate-limited') break;
          if (!(error instanceof MassiveError) || error.code === 'unauthorized') throw error;
          // 一只没有权限或暂时取不到，不丢掉同批已有的报价。
        }
      }
      for (const { target, ticker } of covered) {
        const price = ticker && prices.get(ticker);
        if (price) rows.push({ ...target, ...price });
        else missing.push(target);
      }
      missing.push(...targets.slice(QUOTE_BATCH));
      return { rows, asOf: now(), ...(missing.length ? { missing } : {}) };
    },
  };
}
