import type { Category, Feed, Payload } from '../scenes.ts';
import type { Copy } from './copy.ts';

const DAY = 86_400_000;
export function beijingDate(now: number): string {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function shiftDay(day: string, offset: number): string {
  return new Date(Date.parse(day) + offset * DAY).toISOString().slice(0, 10);
}

export function daysFrom(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftDay(start, i));
}

export function weekOf(start: string): string[] {
  return daysFrom(start, 7);
}

/** 以今天为第一页起点，月历跳转和按周翻页采用同一组七日窗口。 */
export function weekStart(today: string, date: string): string {
  const offset = Math.floor((Date.parse(date) - Date.parse(today)) / (7 * DAY));
  return shiftDay(today, 7 * offset);
}

export function firstOfMonth(date: string, offset = 0): string {
  const first = new Date(date.slice(0, 7) + '-01');
  first.setUTCMonth(first.getUTCMonth() + offset);
  return first.toISOString().slice(0, 10);
}

export function monthGrid(month: string): string[] {
  const first = firstOfMonth(month);
  const lead = (new Date(first).getUTCDay() + 6) % 7;
  const length = (Date.parse(firstOfMonth(first, 1)) - Date.parse(first)) / DAY;
  return daysFrom(shiftDay(first, -lead), Math.ceil((length + lead) / 7) * 7);
}

export interface Entry {
  category: Category;
  date: string;
  time?: string;
  label: string;
  title: string;
  ticker?: string;
  facts: string[];
  important?: boolean;
}

type Data = { [K in Feed]?: Payload<K> };

export function agenda(data: Data, t: Copy, locale: string): Entry[] {
  const entries: Entry[] = [];
  const amount = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 });
  for (const row of data.ipo?.rows ?? []) {
    const stages = [[row.applyDate, 'apply'], [row.ballotDate, 'ballot'], [row.listingDate, 'listing']] as const;
    for (const [date, stage] of stages) {
      if (!date) continue;
      const facts: string[] = [];
      if (stage === 'apply' && row.subscriptionCode) facts.push(t.subscription + ' ' + row.subscriptionCode);
      if (row.board) facts.push(row.board);
      if (row.issuePrice !== undefined) facts.push(t.price + ' ¥' + row.issuePrice);
      if (row.winRatePct !== undefined && stage !== 'apply') facts.push(t.rate + ' ' + row.winRatePct + '%');
      entries.push({ category: 'ipo', date, label: t[stage], title: row.name, ticker: row.ticker, facts });
    }
  }
  for (const row of data.hk?.rows ?? []) {
    const facts = [row.issueCode];
    if (row.price !== undefined) facts.push(t.price + ' HK$' + row.price);
    if (row.entryFee !== undefined) facts.push(t.fee + ' HK$' + row.entryFee);
    // 发行记录编号与证券代码不同，不用它打开标的。
    for (const [date, label] of [[row.closeDate, t.hkClose], [row.listingDate, t.hkListing]] as const) {
      if (date) entries.push({ category: 'ipo', date, label, title: row.name, facts });
    }
  }
  for (const row of data.lockup?.rows ?? []) {
    const facts: string[] = [];
    if (row.confirmed === false) facts.push(t.estimated);
    if (row.shares !== undefined) facts.push(t.shares + ' ' + amount.format(row.shares));
    if (row.ratioPct !== undefined) facts.push(t.ratio + ' ' + row.ratioPct + '%');
    if (row.marketCap !== undefined) facts.push(t.value + ' ¥' + amount.format(row.marketCap));
    if (row.type) facts.push(row.type);
    entries.push({ category: 'lockup', date: row.date, label: t.lockup, title: row.name, ticker: row.ticker, facts });
  }
  for (const row of data.macro?.rows ?? []) {
    const facts: string[] = [];
    if (row.country) facts.push(row.country);
    if (row.actual) facts.push(t.actual + ' ' + row.actual);
    if (row.forecast) facts.push(t.forecast + ' ' + row.forecast);
    if (row.previous) facts.push(t.previous + ' ' + row.previous);
    entries.push({ category: 'macro', date: row.date, time: row.time, label: t.macro, title: row.event,
      important: (row.importance ?? 0) >= 4, facts });
  }
  for (const row of data.fund?.rows ?? []) {
    entries.push({ category: 'fund', date: row.startDate, label: t.fundOpen, title: row.code, facts: [] });
    entries.push({ category: 'fund', date: row.endDate, label: t.fundClose, title: row.code, facts: [] });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
}

export function byDate(entries: Entry[], days: string[], category: Category | 'all', search: string) {
  const groups = new Map(days.map(day => [day, [] as Entry[]]));
  const query = search.trim().toLowerCase();
  for (const entry of entries) {
    if (category !== 'all' && entry.category !== category) continue;
    if (query && ![entry.title, entry.ticker, entry.label, ...entry.facts].join(' ').toLowerCase().includes(query)) continue;
    groups.get(entry.date)?.push(entry);
  }
  return groups;
}
