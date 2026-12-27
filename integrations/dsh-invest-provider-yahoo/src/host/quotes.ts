import type { DatasetProvider, EgressPort, QuoteFacet, QuoteRow, QuoteTarget } from 'dsh-invest';
import { CHART_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, numberOf, readYahoo, record, YahooError } from './parse.ts';
import { yahooStream } from './stream.ts';
import { datasetSymbol } from './symbol.ts';

const BATCH = 16;
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// chartPreviousClose is the day BEFORE the entire spark window, not yesterday.
function readRow(item: unknown, requested: Set<string>, session = false) {
  if (!record(item) || !Array.isArray(item.response)) return;
  const r = item.response[0];
  if (!record(r) || !record(r.meta)) return;
  const {
    symbol,
    currency,
    regularMarketTime,
    regularMarketPrice: price,
    regularMarketChangePercent,
    regularMarketDayHigh,
    regularMarketDayLow,
    regularMarketVolume,
    gmtoffset,
  } = r.meta;
  const previousClose = r.meta.previousClose ?? (session ? r.meta.chartPreviousClose : undefined);
  const changePct = numberOf(regularMarketChangePercent) ?? (positive(previousClose) && positive(price)
    ? (price / previousClose - 1) * 100 : undefined);
  if (
    typeof symbol !== 'string' ||
    !requested.has(symbol) ||
    item.symbol !== symbol ||
    typeof currency !== 'string' ||
    !/^[A-Za-z]{3}$/.test(currency) ||
    !positive(price) ||
    !positive(regularMarketTime) ||
    regularMarketTime > 1e11 ||
    typeof gmtoffset !== 'number' ||
    !Number.isInteger(gmtoffset) ||
    Math.abs(gmtoffset) > 50400 ||
    changePct === undefined || !Number.isFinite(changePct) || changePct <= -100
  )
    return;
  const closes: unknown =
    record(r.indicators) && Array.isArray(r.indicators.quote) && r.indicators.quote[0]?.close;
  return {
    symbol,
    timestamp: regularMarketTime * 1000,
    prevClose: positive(previousClose) ? previousClose : undefined,
    currency,
    price,
    changePct,
    marketTime: new Date((regularMarketTime + gmtoffset) * 1000).toISOString().slice(0, 19).replace('T', ' '),
    high: positive(regularMarketDayHigh) ? regularMarketDayHigh : undefined,
    low: positive(regularMarketDayLow) ? regularMarketDayLow : undefined,
    volume: positive(regularMarketVolume) ? regularMarketVolume : undefined,
    closes: Array.isArray(closes) ? closes.filter(positive).slice(-31) : [],
  };
}

type SparkRow = NonNullable<ReturnType<typeof readRow>>;

export async function spark(port: EgressPort, symbols: readonly string[], session = false) {
  const requested = new Set(symbols);
  const window = session ? 'range=1d&interval=5m' : 'range=1mo&interval=1d';
  const url = CHART_BASE + '/v7/finance/spark?' + window + '&symbols='
    + [...requested].map(encodeURIComponent).join(',');
  const data = await readYahoo(port, url, { 'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json' });
  if (!record(data) || !record(data.spark) || !Array.isArray(data.spark.result)) throw new YahooError('Invalid Yahoo spark', 'upstream-error');
  const rows = new Map<string, SparkRow>();
  for (const item of data.spark.result) {
    const row = readRow(item, requested, session);
    if (row) rows.set(row.symbol, row);
  }
  return rows;
}

/** 上游按规范代码去重，返回时恢复调用方的 venue / ticker / market。 */
function yahooQuoteFacet(symbolOf: (raw: string) => string | undefined): QuoteFacet {
  return {
    caps: { batch: BATCH, fields: ['high', 'low'] },
    async quote(targets, port, options) {
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      const entries = targets.slice(0, BATCH).map((target) => ({ target, symbol: symbolOf(target.ticker) }));
      const symbols = entries.flatMap(({ symbol }) => symbol ? [symbol] : []);
      const prices = symbols.length ? await spark(port, symbols) : undefined;
      for (const { target, symbol } of entries) {
        const price = symbol && prices?.get(symbol);
        if (!price) {
          missing.push(target);
          continue;
        }
        const cells: Record<string, number> = {};
        for (const field of ['high', 'low'] as const) {
          const value = price[field];
          if (value !== undefined && options?.fields?.includes(field)) cells[field] = value;
        }
        rows.push({
          ...(Object.keys(cells).length ? { cells } : {}),
          ...target, price: price.price, timestamp: price.timestamp,
          prevClose: price.prevClose, pct: price.changePct, volume: price.volume,
        });
      }
      return { rows, missing: missing.concat(targets.slice(BATCH)), asOf: Date.now() };
    },
  };
}

export function yahooQuotes(symbolOf: (raw: string) => string | undefined, family: 'stock' | 'spot' | 'fx' = 'stock') {
  return { quote: yahooQuoteFacet(symbolOf), stream: yahooStream(symbolOf, family) };
}

export const globalQuotes: DatasetProvider = {
  id: 'yahoo:global-quotes',
  plugin: PLUGIN_NAME,
  title: { zh: '全球多资产批量行情', en: 'Global multi-asset quotes' },
  description: {
    zh: '交易所当地时间、本币报价及近一个月日线收盘价',
    en: 'Exchange local time, local currency quotes and one month of daily closes',
  },
  minIntervalMs: 60000,
  cacheTtlMs: 60000,
  // Up to five sequential spark requests share the same dataset deadline.
  readTimeoutMs: 18000,
  params: { symbols: { type: 'string', description: 'Yahoo symbols e.g. AAPL,^GSPC,EURUSD=X,BTC-USD,GC=F (max 80)' } },
  classifyError: classifyYahooError,
  async read({ params, port, signal }) {
    const input = params['symbols'];
    const symbols =
      typeof input === 'string' ? [...new Set(input.split(',').map((s) => s.trim().toUpperCase()))] : [];
    if (
      !symbols.length ||
      symbols.length > 80 ||
      symbols.some((symbol) => !datasetSymbol(symbol))
    )
      throw Object.assign(new Error('Invalid Yahoo symbols'), { code: 'bad-args' });
    const quotes = new Map<string, SparkRow>();
    let error: unknown;
    for (let start = 0; start < symbols.length; start += BATCH) {
      signal?.throwIfAborted();
      try {
        const batch = await spark(port, symbols.slice(start, start + BATCH));
        for (const [symbol, row] of batch) {
          quotes.set(symbol, row);
        }
      } catch (cause) {
        error = cause;
        // 某一批被上游拒绝时继续，其余网络异常与限流不重试。
        if (!(cause instanceof YahooError)) break;
      }
    }
    signal?.throwIfAborted();
    if (!quotes.size) throw error ?? new Error('No Yahoo quotes available');
    return { quotes: [...quotes.values()], unavailable: symbols.filter((s) => !quotes.has(s)) };
  },
};
