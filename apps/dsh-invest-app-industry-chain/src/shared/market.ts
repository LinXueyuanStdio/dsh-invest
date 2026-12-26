import { domestic, type Listing, companies, type Chain, type Station, type Material } from './chains.ts';

export interface Quote {
  symbol: string;
  price: number;
  changePct: number;
  amount?: number;
  currency?: string;
  closes?: number[];
  volume?: number;
  marketTime: string;
  pe?: number;
  pb?: number;
  marketCapYi?: number;
  turnover?: number;
  vr?: number;
  previousClose?: number;
  open?: number;
  high?: number;
  low?: number;
}
export interface Contract {
  symbol: string;
  product: string;
  settle?: number | null;
  prevSettle?: number | null;
  volume?: number | null;
  openInterest?: number | null;
}
export interface Daily {
  date: string;
  rows: Contract[];
}
export interface Feeds {
  'chain:catalog': { chain: string; listings: Record<string, Listing> };
  'chain:global': { quotes: Quote[] };
  'chain:quotes': { quotes: Quote[] };
  'chain:gfex': Daily;
  'chain:shfe': Daily;
  'chain:trend': { points: { time: string; price: number }[]; previousClose?: number; ticker: string };
  'chain:flow': { points: { date: string; mainNet: number }[]; ticker: string };
}

export type Feed = keyof Feeds;
const record = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object';
export const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
export function valid<K extends Feed>(key: K, data: unknown): data is Feeds[K] {
  if (!record(data)) return false;
  if (key === 'chain:catalog')
    return (
      typeof data.chain === 'string' &&
      record(data.listings) &&
      Object.values(data.listings).every(
        (r) =>
          record(r) &&
          typeof r.venue === 'string' &&
          typeof r.ticker === 'string' &&
          r.market === 'stock' &&
          (r.name === undefined || typeof r.name === 'string'),
      )
    );
  if (key === 'chain:global')
    return (
      Array.isArray(data.quotes) &&
      data.quotes.every(
        (q) =>
          record(q) &&
          typeof q.symbol === 'string' &&
          !domestic(q.symbol) &&
          typeof q.marketTime === 'string' &&
          typeof q.currency === 'string' &&
          finite(q.price) &&
          finite(q.changePct) &&
          Array.isArray(q.closes) &&
          q.closes.every(finite) &&
          ['volume', 'low', 'high'].every((k) => q[k] === undefined || finite(q[k])),
      )
    );
  if (key === 'chain:quotes')
    return (
      Array.isArray(data.quotes) &&
      data.quotes.every(
        (q) =>
          record(q) &&
          typeof q.symbol === 'string' &&
          typeof q.marketTime === 'string' &&
          ['price', 'changePct', 'amount', 'open', 'high', 'low', 'previousClose'].every((k) => finite(q[k])),
      )
    );
  if (key === 'chain:gfex' || key === 'chain:shfe')
    return (
      typeof data.date === 'string' &&
      Array.isArray(data.rows) &&
      data.rows.every(
        (r) =>
          record(r) &&
          typeof r.symbol === 'string' &&
          typeof r.product === 'string' &&
          ['settle', 'prevSettle', 'volume', 'openInterest'].every((k) => r[k] == null || finite(r[k])),
      )
    );
  return (
    typeof data.ticker === 'string' &&
    Array.isArray(data.points) &&
    data.points.every(
      (p) =>
        record(p) &&
        (key === 'chain:trend'
          ? typeof p.time === 'string' && finite(p.price)
          : typeof p.date === 'string' && finite(p.mainNet)),
    )
  );
}
export const symbols = (chain: Chain, global = false) => ({
  symbols: companies(chain)
    .map((f) => f.symbol)
    .filter((s) => domestic(s) !== global)
    .sort()
    .join(','),
});
export const latest = { date: 'latest' };
export function contracts(day: Daily | undefined, code: Material) {
  return (
    day?.rows
      .filter(
        (row): row is Contract & { settle: number } =>
          row.product.toLowerCase() === code && finite(row.settle) && row.settle > 0,
      )
      .sort(
        (a, b) =>
          (b.volume ?? -1) - (a.volume ?? -1) ||
          (b.openInterest ?? -1) - (a.openInterest ?? -1) ||
          a.symbol.localeCompare(b.symbol),
      ) ?? []
  );
}
export const delta = (r: Contract) =>
  finite(r.settle) && finite(r.prevSettle) && r.prevSettle > 0 ? (r.settle / r.prevSettle - 1) * 100 : undefined;
export function aggregate(node: Station, quotes: Map<string, Quote>) {
  const rows = node.firms.flatMap((f) => quotes.get(f.symbol) ?? []);
  return {
    count: rows.length,
    change: rows.length ? rows.reduce((s, q) => s + q.changePct, 0) / rows.length : undefined,
    amount: rows.some((q) => finite(q.amount)) ? rows.reduce((s, q) => s + (q.amount ?? 0), 0) : undefined,
  };
}
export function compare(a: number | string | undefined, b: number | string | undefined, asc: boolean) {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);
  return (
    (asc ? 1 : -1) *
    (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'zh'))
  );
}
