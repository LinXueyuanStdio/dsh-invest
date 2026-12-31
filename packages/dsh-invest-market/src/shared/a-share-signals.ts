import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord } from './scene-validate.ts';

export const SIGNAL = {
  repo: 'market:repo-fixing',
  north: 'market:northbound-turnover',
  fx: 'market:usd-cny-reference',
  futures: 'market:futures-closes',
} as const;

export interface DailyLine {
  symbol: string;
  points: { date: string; close: number }[];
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
