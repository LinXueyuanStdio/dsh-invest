import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isRecord, isText, isNumber } from './scene-validate.ts';

export const DAILY = 'market:derivatives-daily';
export type DailyKind = 'futures' | 'index' | 'commodity';
export interface Contract {
  symbol: string;
  product: string;
  close: number;
  change: number;
  pct: number;
  volume: number;
  interestChange?: number;
  right?: 'call' | 'put';
  strike?: number;
}

export interface DailyBoard {
  date: string;
  coverage: string[];
  rows: Contract[];
}

export const dailyScene: SceneDeclaration = {
  id: DAILY, version: 1, budgetMs: 14000,
  title: scenePath('futures', { zh: '期货与期权收盘排行', en: 'Futures and options at close' }),
  validate(data) {
    return isRecord(data) && isText(data.date) && Array.isArray(data.coverage) && data.coverage.every(isText)
      && Array.isArray(data.rows) && data.rows.length > 0 && data.rows.every(r =>
        isRecord(r) && isText(r.product) && isText(r.symbol) && isNumber(r.close)
        && isNumber(r.change) && isNumber(r.pct) && isNumber(r.volume)
        && (r.interestChange === undefined || isNumber(r.interestChange))
        && (r.right === undefined || ((r.right === 'put' || r.right === 'call') && isNumber(r.strike))))
      || 'Invalid derivatives daily data';
  },
};
