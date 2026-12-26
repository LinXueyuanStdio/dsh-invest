import type { SceneDeclaration } from 'dsh-invest';
import { isNumber, isRecord } from './scene-validate.ts';
import { scenePath } from './scene-title.ts';

export const TENORS = ['m3', 'm6', 'y1', 'y3', 'y5', 'y7', 'y10', 'y30'] as const;
export const CURVES = ['treasury', 'bank_aaa', 'mtn_aaa'] as const;
export type Tenor = typeof TENORS[number];
export type YieldRow = Readonly<Record<Tenor, number | null>> & {
  date: string; curve: typeof CURVES[number];
};
export interface YieldPayload { rows: readonly YieldRow[] }

export const YIELD_SCENE: SceneDeclaration = {
  id: 'market:yield-curves', version: 1,
  title: scenePath('convertible', { zh: '收益率曲线', en: 'Yield curves' }),
  validate(data) {
    if (!isRecord(data) || !Array.isArray(data.rows)) return 'Missing yield curves';
    for (const row of data.rows) {
      if (!isRecord(row) || !CURVES.some(c => c === row.curve)
        || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(row.date)) return 'Invalid curve or date';
      if (TENORS.some(key => row[key] !== null && !isNumber(row[key]))) return 'Invalid yield';
    }
    return true;
  },
};
