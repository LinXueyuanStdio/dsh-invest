export const feeds = {
  ipo: { id: 'calendar:ipo', params: { limit: 100 } },
  lockup: { id: 'calendar:lockup', params: { days: 90, limit: 1000 } },
  macro: { id: 'calendar:macro', params: { limit: 200 } },
  hk: { id: 'calendar:hk-ipo', params: {} },
  fund: { id: 'calendar:fund', params: {} },
} as const;
export type Feed = keyof typeof feeds;
export const feedKeys = Object.keys(feeds) as Feed[];
export const categories = ['ipo', 'lockup', 'macro', 'fund'] as const;
export type Category = typeof categories[number];

export interface CalendarParams {
  category?: Category;
  /** 未来 90 天仅适用于解禁，选定具体日期时优先显示单日。 */
  range?: 'week' | '90d';
  /** 北京时间 YYYY-MM-DD。 */
  date?: string;
  search?: string;
}

interface Stock {
  name: string;
  ticker: string;
}
interface Ipo extends Stock {
  applyDate?: string;
  subscriptionCode?: string;
  ballotDate?: string;
  listingDate?: string;
  issuePrice?: number;
  board?: string;
  winRatePct?: number;
}
interface HkIpo {
  name: string;
  issueCode: string;
  closeDate?: string;
  listingDate?: string;
  price?: string | number;
  entryFee?: number;
}
interface Fund {
  code: string;
  startDate: string;
  endDate: string;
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
interface Rows { ipo: Ipo; lockup: Lockup; macro: Macro; hk: HkIpo; fund: Fund }
export interface Payload<K extends Feed> { rows: Rows[K][]; count?: number; partial?: boolean }

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function validRow(kind: Feed, row: Record<string, unknown>) {
  const text = (value: unknown) => typeof value === 'string' && value.trim() !== '';
  const optional = (fields: string[], check: (value: unknown) => boolean) =>
    fields.every(key => row[key] === undefined || check(row[key]));
  if (kind === 'macro') {
    return validDate(row.date) && text(row.event)
      && (row.time === undefined || (typeof row.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)))
      && optional(['country', 'forecast', 'previous', 'actual'], text)
      && optional(['importance'], Number.isFinite);
  }
  if (kind === 'fund') {
    return text(row.code) && validDate(row.startDate) && validDate(row.endDate) && row.startDate <= row.endDate;
  }
  if (kind === 'hk') {
    return text(row.name) && text(row.issueCode) && (validDate(row.closeDate) || validDate(row.listingDate))
      && optional(['closeDate', 'listingDate'], validDate) && optional(['entryFee'], Number.isFinite)
      && optional(['price'], value => text(value) || Number.isFinite(value));
  }
  if (!text(row.name) || typeof row.ticker !== 'string' || !/^\d{6}$/.test(row.ticker)) return false;
  if (kind === 'ipo') {
    return (validDate(row.applyDate) || validDate(row.listingDate))
      && optional(['applyDate', 'ballotDate', 'listingDate'], validDate)
      && optional(['issuePrice', 'winRatePct'], Number.isFinite) && optional(['board', 'subscriptionCode'], text);
  }
  return validDate(row.date) && optional(['type'], text)
    && optional(['shares', 'marketCap', 'ratioPct', 'batch'], Number.isFinite)
    && (row.confirmed === undefined || typeof row.confirmed === 'boolean');
}

export function validPayload<K extends Feed>(kind: K, value: unknown): value is Payload<K> {
  if (!value || typeof value !== 'object' || !('rows' in value) || !Array.isArray(value.rows)) return false;
  return (!('count' in value) || Number.isFinite(value.count))
    && (!('partial' in value) || typeof value.partial === 'boolean')
    && value.rows.every((row: unknown) => !!row && typeof row === 'object'
      && validRow(kind, row as Record<string, unknown>));
}
