import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord } from './scene-validate.ts';

export const SIGNAL = {
  repo: 'market:repo-fixing',
  north: 'market:northbound-turnover',
  fx: 'market:usd-cny-reference',
  futures: 'market:futures-closes',
  minutes: 'market:signal-minutes',
  reverseRepo: 'market:reverse-repo-closes',
} as const;

export interface DailyLine {
  symbol: string;
  points: { date: string; close: number }[];
}
export interface MinuteLine {
  symbol: string;
  /** Beijing date and time, YYYY-MM-DD HH:mm. Turnover is cumulative yuan. */
  points: { date: string; value: number }[];
}

function minuteLine(data: unknown) {
  if (!isRecord(data) || typeof data.symbol !== 'string'
    || !['000001', '000016', '399296', 'turnover', 'GC001', 'USDCNY', 'a50', 'ym', 't', 'ts'].includes(data.symbol)
    || !Array.isArray(data.points) || !data.points.length || data.points.length > 1500) return false;
  let last = '';
  let amount = 0;
  return data.points.every(p => {
    if (!isRecord(p) || typeof p.date !== 'string' || !day(p.date.slice(0, 10))
      || !/^ (?:[01]\d|2[0-3]):[0-5]\d$/.test(p.date.slice(10)) || p.date <= last || !isNumber(p.value)
      || (data.symbol === 'turnover' ? p.value < amount : p.value <= 0)) return false;
    last = p.date;
    amount = p.value;
    return true;
  });
}

export interface RepoRates {
  rows: { date: string; r001: number; r007: number }[];
}
export interface Northbound {
  date: string;
  markets: { market: string; turnover: number }[];
}

function day(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

export function datedRows(value: unknown, check: (row: Record<string, unknown>) => boolean) {
  let last = '';
  return Array.isArray(value) && value.length <= 2000 && value.every(row => {
    if (!isRecord(row) || !day(row.date) || row.date <= last || !check(row)) return false;
    last = row.date;
    return true;
  });
}

function priceScene(id: string, zh: string, en: string, symbols: string[]): SceneDeclaration {
  return {
    id, version: 1, budgetMs: 12000, title: scenePath('a-share', { zh, en }),
    validate: value => isRecord(value) && typeof value.symbol === 'string' && symbols.includes(value.symbol)
      && datedRows(value.points, row => isNumber(row.close) && row.close > 0) || 'Invalid daily closes',
  };
}

export const SIGNAL_SCENES: SceneDeclaration[] = [
  {
    id: SIGNAL.minutes, version: 1, budgetMs: 12000,
    title: scenePath('a-share', { zh: '大盘指标分时', en: 'Market indicators by minute' }),
    validate: value => minuteLine(value) || 'Invalid minute series',
  },
  priceScene(SIGNAL.reverseRepo, '隔夜国债逆回购日线', 'Overnight reverse repo', ['GC001']),
  priceScene(SIGNAL.futures, '股指与国债期货日线', 'Equity and Treasury futures', ['a50', 'ym', 't', 'ts']),
  priceScene(SIGNAL.fx, '美元兑人民币参考汇率', 'USD/CNY reference rates', ['USDCNY']),
  {
    id: SIGNAL.repo, version: 1, budgetMs: 12000,
    title: scenePath('a-share', { zh: '银行间回购定盘利率', en: 'Interbank repo fixings' }),
    validate: value => isRecord(value) && value.kind === 'FR'
      && datedRows(value.rows, row => isNumber(row.r001) && isNumber(row.r007)) || 'Invalid repo fixings',
  },
  {
    id: SIGNAL.north, version: 1, budgetMs: 15000,
    title: scenePath('a-share', { zh: '北向成交额', en: 'Northbound turnover' }),
    validate: value => isRecord(value) && day(value.date) && Array.isArray(value.markets)
      && value.markets.length <= 2 && new Set(value.markets.map(row => row?.market)).size === value.markets.length
      && value.markets.every(row => isRecord(row) && (row.market === 'SSE Northbound' || row.market === 'SZSE Northbound')
        && isNumber(row.turnover) && row.turnover >= 0) || 'Invalid Stock Connect turnover',
  },
];
