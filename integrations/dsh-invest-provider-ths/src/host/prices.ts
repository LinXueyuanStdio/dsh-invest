import type { Bar, HistoryFacet, QuoteFacet, QuoteRow, QuoteTarget, SnapshotFacet } from 'dsh-invest';
import { ApiError, items, invalid, malformed, type Row, type ThsClient } from './api-client.ts';
import type { Market } from './catalog.ts';

export const DAY = 86_400_000;
const SHANGHAI = 28_800_000;

export function numberOf(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function pricePath(market: Market) {
  if (market.asset === 'index') return '/api/a-share-index/prices';
  if (market.asset === 'etf') return '/api/fund/market';
  return '/api/a-share/prices';
}

function classifyError(error: unknown) {
  if (error instanceof ApiError && (error.code === 'not-covered' || error.code === 'rate-limited')) return error.code;
  if (error instanceof ApiError && error.code === 'unconfigured') return 'not-covered';
  return 'upstream-error' as const;
}

// Exchange dates are Shanghai dates. The chart and lake use UTC period starts.
function periodStart(ms: number, tf: string) {
  const day = Math.floor((ms + SHANGHAI) / DAY) * DAY;
  const date = new Date(day);
  if (tf === '1M') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  return tf === '1w' ? day - ((date.getUTCDay() + 6) % 7) * DAY : day;
}

function barOf(row: Row, tf: string): Bar {
  const date = numberOf(row.date_ms);
  const open = numberOf(row.open_price);
  const high = numberOf(row.high_price);
  const low = numberOf(row.low_price);
  const close = numberOf(row.close_price);
  if (!date || date < 0 || date > 8e15 || !open || !high || !low || !close || low < 0 || high < Math.max(open, close) || low > Math.min(open, close)) malformed();
  return {
    eventTime: periodStart(date, tf) as Bar['eventTime'], open, high, low, close,
    volume: numberOf(row.volume), amount: numberOf(row.turnover),
  };
}

export function historyOf(client: ThsClient, market: Market): HistoryFacet {
  const equity = market.asset === 'equity';
  // The ETF wire has adjust: null but the published prices are forward-adjusted.
  const defaultAdjust = market.asset === 'etf' ? 'qfq' : 'none';
  return {
    caps: {
      timeframes: equity ? ['1d', '1w', '1M'] : ['1d'], pageSize: 2500,
      adjust: equity ? ['none', 'qfq', 'hfq'] : [defaultAdjust],
      ...(equity ? { planes: { stock: 'stock:cn' } } : {}),
    },
    classifyError,
    async fetch({ series, from, to = Date.now(), limit = 500, credentials }, port) {
      const code = market.fullCode(series.symbol);
      if (!code || series.venue !== market.id || series.family !== market.family) throw new ApiError('not-covered', 'Unknown THS instrument');
      const tf = series.timeframe;
      const adjust = series.adjust ?? defaultAdjust;
      if (tf !== '1d' && (!equity || (tf !== '1w' && tf !== '1M'))) invalid('Unsupported THS interval');
      if (!equity && adjust !== defaultAdjust) invalid('Adjustment not supported');
      if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(to) || (from !== undefined && (!Number.isFinite(from) || from > to))) {
        invalid('Invalid THS history window');
      }
      const count = Math.min(limit, 2500);
      const span = tf === '1M' ? 31 : tf === '1w' ? 7 : 2;
      const boundary = new Date(to);
      boundary.setUTCFullYear(boundary.getUTCFullYear() - (equity ? 10 : 5));
      if (!equity) {
        const earliest = new Date(periodStart(Date.now(), '1d'));
        earliest.setUTCFullYear(earliest.getUTCFullYear() - 5);
        boundary.setTime(Math.max(+boundary, +earliest - SHANGHAI));
        if (to < +boundary) throw new ApiError('not-covered', 'THS only covers the last five years');
      }
      const start = Math.max(0, boundary.getTime(), periodStart(from ?? to - (count * span + 14) * DAY, tf) - SHANGHAI);
      const interval = tf === '1M' ? '1mo' : tf;
      const params = {
        ...(tf === '1d' ? { thscode: code } : { thscodes: code }),
        interval, start, end: to,
        ...(equity ? { adjust: ({ none: 'none', qfq: 'forward', hfq: 'backward' })[adjust] } : {}),
      };
      const path = pricePath(market) + (tf === '1d' ? '/historical' : '/historical-batch');
      const data = await client.get(port, path, params, { credentials });
      const group = tf === '1d' ? data : items(data).find(row => row.thscode === code);
      if (!group) throw new ApiError('not-covered', 'THS omitted the requested instrument');
      if (data.interval && data.interval !== interval || equity && data.adjust && data.adjust !== params.adjust) malformed();
      const earliest = Math.max(from ?? 0, periodStart(start, tf));
      const byTime = new Map<number, Bar>();
      for (const row of items(group)) {
        const bar = barOf(row, tf);
        if (bar.eventTime >= earliest && bar.eventTime <= to) byTime.set(bar.eventTime, bar);
      }
      return { bars: [...byTime.values()].sort((a, b) => a.eventTime - b.eventTime).slice(-count) };
    },
  };
}

export function quotesOf(client: ThsClient, market: Market): QuoteFacet {
  return {
    caps: { batch: 100 },
    async quote(targets, port) {
      const codes = targets.map(t => t.venue === market.id && (!t.market || t.market === market.family) ? market.fullCode(t.ticker) : undefined);
      const unique = [...new Set(codes.filter((code): code is string => !!code))];
      const found = new Map<string, { row: Row; timestamp: number }>();
      for (let i = 0; i < unique.length; i += 100) {
        const field = market.asset === 'etf' ? 'thscode' : 'thscodes';
        const data = await client.get(port, pricePath(market) + '/snapshot', { [field]: unique.slice(i, i + 100).join(',') });
        const timestamp = numberOf(data.timestamp);
        for (const row of items(data)) {
          if (timestamp && typeof row.thscode === 'string') found.set(row.thscode, { row, timestamp });
        }
      }
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      targets.forEach((target, i) => {
        const match = found.get(codes[i] ?? '');
        const price = numberOf(match?.row.last_price);
        if (!match || !price || price < 0) { missing.push(target); return; }
        const { row, timestamp } = match;
        rows.push({ ...target, price, timestamp, prevClose: numberOf(row.prev_price), pct: numberOf(row.price_change_ratio_pct),
          chg: numberOf(row.price_change), amount: numberOf(row.turnover), volume: numberOf(row.volume) });
      });
      return { rows, missing, asOf: Date.now() };
    },
  };
}

export function snapshotOf(client: ThsClient, market: Market): SnapshotFacet {
  return {
    caps: { markets: ['stock'] }, classifyError,
    async read(port) {
      const tickers = [];
      for (let offset = 0; offset < 100_000;) {
        const data = await client.get(port, '/api/a-share/prices/snapshot', { limit: 1000, offset });
        const page = items(data);
        const total = numberOf(data.total);
        if (total === undefined || !page.length && offset < total) malformed();
        for (const row of page) {
          const price = numberOf(row.last_price);
          if (!price || price < 0 || typeof row.thscode !== 'string' || !market.fullCode(row.thscode)) continue;
          tickers.push({ ticker: row.thscode.slice(0, 6), price, prevClose: numberOf(row.prev_price), changePct: numberOf(row.price_change_ratio_pct),
            open: numberOf(row.open_price), high: numberOf(row.high_price), low: numberOf(row.low_price),
            volume: numberOf(row.volume), quoteVolume: numberOf(row.turnover) });
        }
        offset += page.length;
        if (offset >= total) return { tickers, asOf: Date.now() };
      }
      return malformed();
    },
  };
}
