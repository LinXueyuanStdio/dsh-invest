/** 沪深是互补的截面，不能作为同一场景的两个候选。 */
import type { SceneDeclaration } from 'dsh-invest';
import { FLOW_SCENE, FLOW_SOURCE, periods } from './etf-flow.ts';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord, isText, type Verdict } from './scene-validate.ts';

export const SCENE_SH_SHARES = 'market:etf-shares-sh';
export const SCENE_SZ_SHARES = 'market:etf-shares-sz';
export const CALENDAR_SOURCES = ['szse:trading-calendar', 'baostock:trade-dates'] as const;
export const SCENE_CALENDAR = 'market:trading-calendar';

export interface Shares {
  date: string;
  rows: readonly { code: string; name: string; shares10k: number }[];
}

export interface Calendar {
  days: { date: string; isOpen: boolean }[];
}

function day(value: unknown): boolean {
  return isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
}

export function validateShares(value: unknown): Verdict {
  if (!isRecord(value) || !day(value.date) || !Array.isArray(value.rows)) return '缺少日期或份额列表';
  for (const row of value.rows) {
    if (!isRecord(row) || !isText(row.code) || !/^\d{6}$/.test(row.code) || !isText(row.name)
      || !isNumber(row.shares10k) || row.shares10k < 0) return 'ETF 份额行无效';
  }
  return true;
}

function series(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.dates) || !value.dates.every(day) || !isRecord(value.cats)) return false;
  const n = value.dates.length;
  return isRecord(value.prices) && isRecord(value.reported)
    && [value.coverage, value.szCount, value.szEligible, value.estimatedCount].every((a) => Array.isArray(a) && a.length === n && a.every(isNumber))
    && [value.total, value.sh, value.sz, ...Object.values(value.cats), ...Object.values(value.prices), ...Object.values(value.reported)].every((a) =>
      Array.isArray(a) && a.length === n && a.every((v) => v === null || isNumber(v)));
}

export const ETF_SCENES: readonly SceneDeclaration[] = [
  {
    id: FLOW_SCENE, version: 1, order: [FLOW_SOURCE],
    title: scenePath('etf', { zh: 'ETF 资金流向', en: 'ETF flows' }),
    validate(v) {
      return isRecord(v) && day(v.date) && (v.szDate === null || day(v.szDate)) && Array.isArray(v.rows)
        && Array.isArray(v.since) && v.since.length === periods.length && v.since.every((d) => d === null || day(d))
        && v.rows.every((r) => isRecord(r) && isText(r.name) && isText(r.code) && isNumber(r.shares)
          && (r.estimated === undefined || isNumber(r.estimated)) && (r.nav === null || isNumber(r.nav)) && Array.isArray(r.bases) && r.bases.length === periods.length
          && r.bases.every((b) => b === null || isNumber(b)))
        && series(v.daily) && series(v.weekly) && series(v.quarterly) && (v.step === 5 || v.step === 20 || v.step === 60)
        && isNumber(v.navPlanned) && (v.navLoaded === undefined || isNumber(v.navLoaded)) && isNumber(v.loaded) && isNumber(v.planned)
        ? true : 'ETF 资金流截面或趋势序列无效';
    },
  },
  {
    id: SCENE_SH_SHARES, version: 1, order: ['sse:etf-shares'],
    title: scenePath('etf', { zh: '沪市 ETF 份额', en: 'Shanghai ETF shares' }),
    validate: validateShares,
  },
  {
    id: SCENE_SZ_SHARES, version: 1, order: ['szse:etf-shares'],
    title: scenePath('etf', { zh: '深市 ETF 份额', en: 'Shenzhen ETF shares' }),
    validate: validateShares,
  },
  {
    id: SCENE_CALENDAR, version: 1, order: CALENDAR_SOURCES,
    title: scenePath('etf', { zh: '交易日历', en: 'Trading calendar' }),
    validate(value) {
      return isRecord(value) && Array.isArray(value.days)
        && value.days.every((item) => isRecord(item) && day(item.date) && typeof item.isOpen === 'boolean')
        ? true : '交易日历无效';
    },
  },
];
