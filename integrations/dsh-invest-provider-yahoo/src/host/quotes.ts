import type { DatasetProvider } from 'dsh-invest';
import { CHART_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// chartPreviousClose is the day BEFORE the entire spark window, not yesterday.
function readRow(item: unknown, requested: Set<string>) {
  if (!record(item) || !Array.isArray(item.response)) return;
  const r = item.response[0];
  if (!record(r) || !record(r.meta)) return;
  const {
    symbol,
    currency,
    regularMarketTime,
    regularMarketPrice: price,
    regularMarketChangePercent: changePct,
    regularMarketDayHigh,
    regularMarketDayLow,
    regularMarketVolume,
    gmtoffset,
  } = r.meta;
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
    typeof changePct !== 'number' ||
    !Number.isFinite(changePct) ||
    changePct <= -100
  )
    return;
  const closes: unknown =
    record(r.indicators) && Array.isArray(r.indicators.quote) && r.indicators.quote[0]?.close;
  return {
    symbol,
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

export const globalQuotes: DatasetProvider = {
  id: 'yahoo:global-quotes',
  plugin: PLUGIN_NAME,
  title: { zh: '全球股票批量行情', en: 'Global equity quotes' },
  description: {
    zh: '交易所当地时间、本币报价及近一个月日线收盘价',
    en: 'Exchange local time, local currency quotes and one month of daily closes',
  },
  minIntervalMs: 60000,
  cacheTtlMs: 60000,
  // Up to five sequential spark requests share the same dataset deadline.
  readTimeoutMs: 18000,
  params: { symbols: { type: 'string', description: 'Comma-separated Yahoo equity symbols (max 80)' } },
  async read({ params, port, signal }) {
    const input = params['symbols'];
    const symbols =
      typeof input === 'string' ? [...new Set(input.split(',').map((s) => s.trim().toUpperCase()))] : [];
    if (
      !symbols.length ||
      symbols.length > 80 ||
      symbols.some((s) => !/^[A-Z0-9][A-Z0-9-]{0,13}(?:\.[A-Z]{1,3})?$/.test(s))
    )
      throw Object.assign(new Error('Invalid Yahoo symbols'), { code: 'bad-args' });
    const batches = Array.from({ length: Math.ceil(symbols.length / 16) }, (_, i) =>
      symbols.slice(i * 16, i * 16 + 16),
    );
    const quotes = new Map<string, NonNullable<ReturnType<typeof readRow>>>();
    let error: unknown;
    // Keep one request in flight per batch reader and respect the host’s backoff.
    for (const batch of batches) {
      signal?.throwIfAborted();
      try {
        const response = await port.fetchJson(
          CHART_BASE + '/v7/finance/spark?range=1mo&interval=1d&symbols=' + batch.join(','),
          { headers: { 'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json' } },
        );
        const data = response.body;
        if (response.status === 429) {
          error = new Error('Yahoo spark HTTP 429');
          break;
        }
        if (response.status !== 200 || !record(data) || !record(data.spark) || !Array.isArray(data.spark.result)) {
          error = new Error('Yahoo spark HTTP ' + response.status);
          continue;
        }
        const requested = new Set(batch);
        for (const row of data.spark.result) {
          const q = readRow(row, requested);
          if (q) quotes.set(q.symbol, q);
        }
      } catch (cause) {
        error = cause;
        break;
      }
    }
    if (!quotes.size) throw error ?? new Error('No Yahoo quotes available');
    return { quotes: [...quotes.values()], unavailable: symbols.filter((s) => !quotes.has(s)) };
  },
};
