export const feeds = {
  ipo: { id: 'calendar:ipo', params: { limit: 100 } },
  lockup: { id: 'calendar:lockup', params: { days: 7, limit: 500 } },
  macro: { id: 'calendar:macro', params: { limit: 100 } },
} as const;
export type Category = keyof typeof feeds;
export const categories = Object.keys(feeds) as Category[];

export interface CalendarParams {
  category?: Category;
  /** 北京时间，须在从今天起的七天内。 */
  date?: string;
  search?: string;
}

interface Stock {
  name: string;
  ticker: string;
}
interface Ipo extends Stock {
  applyDate: string;
  ballotDate?: string;
  listingDate?: string;
  issuePrice?: number;
  board?: string;
  winRatePct?: number;
}
interface Lockup extends Stock {
  date: string;
  shares?: number;
  marketCap?: number;
  ratioPct?: number;
  type?: string;
  confirmed?: boolean;
  batch?: number;
}
interface Macro {
  date: string;
  time?: string;
  event: string;
  country?: string;
  importance?: number;
  forecast?: string;
  previous?: string;
  actual?: string;
}
interface Rows { ipo: Ipo; lockup: Lockup; macro: Macro }
export interface Payload<K extends Category> { rows: Rows[K][]; count?: number }

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function validRow(kind: Category, row: Record<string, unknown>) {
  const text = (value: unknown) => typeof value === 'string' && value.trim() !== '';
  const optional = (fields: string[], check: (value: unknown) => boolean) =>
    fields.every(key => row[key] === undefined || check(row[key]));
  if (kind === 'macro') {
    return validDate(row.date) && text(row.event)
      && (row.time === undefined || (typeof row.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)))
      && optional(['country', 'forecast', 'previous', 'actual'], text)
      && optional(['importance'], Number.isFinite);
  }
  if (!text(row.name) || typeof row.ticker !== 'string' || !/^\d{6}$/.test(row.ticker)) return false;
  if (kind === 'ipo') {
    return validDate(row.applyDate) && optional(['ballotDate', 'listingDate'], validDate)
      && optional(['issuePrice', 'winRatePct'], Number.isFinite) && optional(['board'], text);
  }
  return validDate(row.date) && optional(['type'], text)
    && optional(['shares', 'marketCap', 'ratioPct', 'batch'], Number.isFinite)
    && (row.confirmed === undefined || typeof row.confirmed === 'boolean');
}

export function validPayload<K extends Category>(kind: K, value: unknown): value is Payload<K> {
  if (!value || typeof value !== 'object' || !('rows' in value) || !Array.isArray(value.rows)) return false;
  return (!('count' in value) || Number.isFinite(value.count))
    && value.rows.every((row: unknown) => !!row && typeof row === 'object'
      && validRow(kind, row as Record<string, unknown>));
}
