import type { SceneDeclaration } from 'dsh-invest';
import { isNumber, isRecord } from './scene-validate.ts';
import { scenePath } from './scene-title.ts';

export interface ClosingPrices {
  series: { ticker: string; points: { date: string; close: number }[] }[];
}

function validate(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.series) || value.series.length > 10) return 'Expected up to ten series';
  const seen = new Set<string>();
  for (const line of value.series) {
    if (!isRecord(line) || typeof line.ticker !== 'string' || !/^\d{6}$/u.test(line.ticker)
      || seen.has(line.ticker) || !Array.isArray(line.points) || line.points.length > 61) return 'Invalid price series';
    seen.add(line.ticker);
    let last = '';
    for (const point of line.points) {
      if (!isRecord(point) || typeof point.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(point.date)
        || point.date <= last || !isNumber(point.close) || point.close <= 0) return 'Invalid daily close';
      last = point.date;
    }
  }
  return true;
}

export const CLOSES = { index: 'market:index-closes', etf: 'market:etf-closes' } as const;
export const CLOSE_SCENES: SceneDeclaration[] = [
  { id: CLOSES.index, budgetMs: 12_000, order: ['ths:api-index-history-batch', 'tencent:index-closes', 'eastmoney:index-closes'], version: 1, validate, title: scenePath('a-share', { zh: '指数阶段涨跌', en: 'Index returns' }) },
  { id: CLOSES.etf, budgetMs: 12_000, order: ['ths:api-fund-history-batch', 'tencent:etf-closes', 'eastmoney:etf-closes'], version: 1, validate, title: scenePath('etf', { zh: 'ETF 阶段涨跌（前复权）', en: 'ETF returns (forward-adjusted)' }) },
];
