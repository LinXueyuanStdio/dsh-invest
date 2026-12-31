import { invalid } from './api-client.ts';
import { validateIndicatorQuery } from './fund-indicator-params.ts';

const dateFields = ['from', 'to', 'date', 'start_date', 'end_date', 'begin_date'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
const stock = /^\d{6}\.(?:SH|SZ|BJ)$/iu;
const index = /^\d{6}\.(?:SH|SZ|BJ|TI)$/iu;
const code = /^[\w-]+\.[\w]+$/u;

export function isDay(value: unknown): value is string {
  return typeof value === 'string' && datePattern.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export function onlyKeys(params: Readonly<Record<string, unknown>>, allowed: readonly string[]) {
  if (Object.keys(params).some(key => !allowed.includes(key))) invalid('Unknown THS parameter');
}

function checkCodes(path: string, value: string, plural: boolean) {
  const list = value.split(',').map(s => s.trim());
  const stockFilter = path.endsWith('anomaly-analysis-stock') || path.endsWith('auction-stock-opportunities');
  const max = path.endsWith('-batch') ? 10 : stockFilter ? 50
    : path.startsWith('/api/fund/performance/') ? 20 : 100;
  const pattern = path.startsWith('/api/a-share/') ? stock : path.startsWith('/api/a-share-index/') ? index : code;
  if (list.length > (plural || path.endsWith('/fund/market/snapshot') ? max : 1)
    || list.some(s => !pattern.test(s))) invalid('Invalid THS symbol or batch size');
}

export function validateQuery(path: string, p: Record<string, string | number | boolean>) {
  if (path.startsWith('/api/fund/indicators/')) validateIndicatorQuery(path, p);
  if (typeof p.warn_types === 'string' && !p.warn_types.split(',').every(t => /^687(1\d|2[0-7])$/u.test(t.trim()))) {
    invalid('Expected auction opportunity types 68710–68727');
  }
  if (typeof p.thscode === 'string') checkCodes(path, p.thscode, false);
  if (typeof p.thscodes === 'string') checkCodes(path, p.thscodes, true);
  if (typeof p.varieties === 'string' && !/^[A-Z]+(?:,[A-Z]+){0,4}$/u.test(p.varieties)) invalid('Expected 1–5 uppercase varieties');
  if (typeof p.variety === 'string' && (!/^[A-Z]+$/u.test(p.variety)
    || String(p.thscode).match(/^[a-z]+/iu)?.[0].toUpperCase() !== p.variety)) invalid('Variety must match contract');
  if ((p.start === undefined) !== (p.end === undefined)) invalid('Supply both start and end');
  if (typeof p.start === 'number' && typeof p.end === 'number') {
    const end = new Date(p.start);
    end.setUTCFullYear(end.getUTCFullYear() + (path.startsWith('/api/fund/market/') ? 5 : 10));
    if (p.limit !== undefined || p.start > p.end || !Number.isFinite(+end) || p.end > +end) invalid('Invalid THS time range');
  }
  for (const field of dateFields) {
    const value = p[field];
    if (typeof value === 'string' && !isDay(value)) invalid('Expected YYYY-MM-DD: ' + field);
  }
  const start = p.start_date ?? p.begin_date ?? p.from;
  const end = p.end_date ?? p.to;
  if (start !== undefined && end !== undefined && start > end) invalid('Inverted date range');
  if (typeof p.date_ms === 'number' && (p.date_ms + 28_800_000) % 86_400_000 !== 0) invalid('Expected Shanghai midnight');
  if (p.report && !/^\d{4}-[1-4]$/u.test(String(p.report))) invalid('Expected a report quarter');
  if (path.endsWith('/returns') || path.endsWith('/drawdowns')) {
    if (!!p.thscode === !!p.thscodes) invalid('Supply either thscode or thscodes');
  }
  if (path.includes('/news/flash/') && (!/^\d{1,19}$/u.test(String(p.seq)) || BigInt(String(p.seq)) > 9223372036854775807n)) invalid('Invalid news cursor');
  if (typeof p.create_time_ms === 'number' && p.create_time_ms % 1000) invalid('Expected whole seconds in milliseconds');
  if (typeof p.tab === 'string') {
    let tabs: unknown;
    try { tabs = JSON.parse(p.tab); } catch { invalid('Expected JSON tab array'); }
    if (!Array.isArray(tabs) || !tabs.length || tabs.some(t => typeof t !== 'string' || !t.trim())) invalid('Invalid QDII categories');
  }
}
