import { ExecutorApiError } from './view.ts';

interface MarketRange {
  readonly ticker: string;
  /** Inclusive Unix milliseconds. Pagination is in ascending time order when from is supplied. */
  readonly from?: number;
  readonly to?: number;
  readonly limit: number;
}

export type ExecutorMarketQuery =
  | { readonly kind: 'time' | 'instruments' | 'marks' | 'fundingIntervals' }
  | (MarketRange & { readonly kind: 'bars'; readonly timeframe: string })
  | (MarketRange & { readonly kind: 'funding' });

export type ExecutorMarketData =
  | { kind: 'time'; time: number }
  | { kind: 'instruments'; items: readonly {
      ticker: string; tradable: boolean; perpetual?: boolean; baseAsset?: string; quoteAsset?: string;
      stepSize?: string; minQty?: number; minNotional?: number; tickSize?: string;
      marketStepSize?: string; marketMinQty?: number; contractSize?: number;
    }[] }
  | { kind: 'marks'; items: readonly { ticker: string; time: number; price: number }[] }
  | { kind: 'fundingIntervals'; items: readonly { ticker: string; intervalMs: number }[] }
  | { kind: 'funding'; items: readonly { time: number; rate: number }[] }
  | { kind: 'bars'; items: readonly {
      time: number; closeTime: number; open: number; high: number; low: number; close: number;
      volume: number; quoteVolume?: number; takerBuyVolume?: number; takerBuyQuoteVolume?: number; trades?: number;
    }[] };

export function executorMarketQuery(input: unknown): ExecutorMarketQuery {
  function invalid(): never { throw new ExecutorApiError('bad-body', 'invalid market query'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid();
  const query = input as Record<string, unknown>;
  const kind = query['kind'];
  if (kind === 'time' || kind === 'instruments' || kind === 'marks' || kind === 'fundingIntervals') {
    return Object.keys(query).length === 1 ? { kind } : invalid();
  }
  if (kind !== 'bars' && kind !== 'funding') return invalid();
  const allowed = ['kind', 'ticker', 'from', 'to', 'limit'];
  if (kind === 'bars') allowed.push('timeframe');
  if (Object.keys(query).some(field => !allowed.includes(field))) return invalid();
  const ticker = query['ticker'];
  const limit = query['limit'] === undefined ? 500 : query['limit'];
  if (typeof ticker !== 'string' || !ticker.trim() || ticker.length > 128 ||
      typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 1000) return invalid();
  function timestamp(value: unknown) {
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  const from = timestamp(query['from']);
  const to = timestamp(query['to']);
  if (from !== undefined && to !== undefined && from > to) return invalid();
  const range = { ticker, limit, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
  if (kind === 'funding') return { kind, ...range };
  const timeframe = query['timeframe'];
  if (typeof timeframe !== 'string' || !/^[a-zA-Z0-9_-]{1,24}$/.test(timeframe)) return invalid();
  return { kind, timeframe, ...range };
}
