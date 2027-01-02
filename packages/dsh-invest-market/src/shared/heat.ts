import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord, isText } from './scene-validate.ts';

export interface Stock {
  ticker: string;
  name: string;
  price: number;
  changePct: number;
  amount: number;
  industry: string;
}

export interface HeatSnapshot {
  tradeDate?: string;
  rows: Stock[];
  total: number | null;
}

export const heatScene: SceneDeclaration = {
  id: 'market:a-share-heat',
  title: scenePath('a-share', { zh: '市场热力图', en: 'Market heatmap' }),
  version: 1,
  order: ['eastmoney:a-share-heat', 'tushare:a-share-heat', 'baostock:a-share-heat'],
  minIntervalMs: 60_000,
  budgetMs: 12_000,
  validate(data) {
    if (!isRecord(data) || !Array.isArray(data['rows']) || data['rows'].length === 0
      || !(data['total'] === null || isNumber(data['total']))) return 'Invalid heatmap';
    return data['rows'].every((r: unknown) => isRecord(r) && isText(r['ticker']) && isText(r['name'])
      && typeof r['industry'] === 'string' && isNumber(r['amount']) && r['amount'] > 0
      && isNumber(r['price']) && isNumber(r['changePct'])) || 'Invalid stock';
  },
};
