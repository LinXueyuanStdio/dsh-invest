import type { SceneBinding } from 'dsh-invest';
import { BREADTH, CALENDAR, CONSTITUENTS, DIVIDEND, HEAT, INDEX_METHODS, PLUGIN, PROFIT, VALUATION } from '../shared/dataset.ts';
import { BaoError, type Row } from './client.ts';
import { stockCode } from './market.ts';
import { numberOf } from './snapshot.ts';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function table(value: unknown) {
  const { rows, ticker, index } = object(value);
  if (!Array.isArray(rows)) throw new BaoError('upstream-error', '缺少表格');
  return { rows: rows as Row[], ticker, index };
}

const stock: SceneBinding['supports'] = ({ params }) => {
  const { market, ticker } = object(params);
  return (market === undefined || market === 'cn') && typeof ticker === 'string' && !!stockCode(ticker);
};

const common = { plugin: PLUGIN, sceneVersion: 1 };
export const baostockBindings: readonly SceneBinding[] = [
  {
    ...common, scene: 'market:trading-calendar', source: CALENDAR,
    supports: ({ params }) => object(params).start === undefined && object(params).end === undefined,
  },
  { ...common, scene: 'market:a-share-heat', source: HEAT },
  { ...common, scene: 'market:breadth', source: BREADTH },
  { ...common, scene: 'market:a-share-distribution', source: BREADTH },
  {
    ...common, scene: 'instrument:index-constituents', source: CONSTITUENTS,
    supports({ params }) {
      const { index } = object(params);
      return typeof index === 'string' && Object.hasOwn(INDEX_METHODS, index);
    },
    adapt(data) {
      const { index, rows } = table(data);
      return { index, rows: rows.flatMap(row => {
        const code = stockCode(row.code ?? '');
        return code && row.code_name
          ? [{ code: code.slice(3), name: row.code_name, market: code.startsWith('sh.') ? 1 : 0 }] : [];
      }) };
    },
  },
  {
    ...common, scene: 'instrument:financials', source: PROFIT, supports: stock,
    adapt(data) {
      const { ticker, rows } = table(data);
      return { ticker, rows: rows.flatMap(row => row.statDate ? [{
        period: row.statDate, revenue: numberOf(row.MBRevenue), netProfit: numberOf(row.netProfit),
      }] : []).sort((a, b) => b.period.localeCompare(a.period)) };
    },
  },
  {
    ...common, scene: 'instrument:dividend', source: DIVIDEND, supports: stock,
    adapt(data) {
      const { ticker, rows } = table(data);
      return { ticker, rows: rows.flatMap(row => {
        const exDate = row.dividOperateDate || undefined;
        const date = exDate ?? row.dividPlanDate;
        return date ? [{
          date, exDate, dividendPerShare: numberOf(row.dividCashPsBeforeTax), content: row.dividCashStock || undefined,
        }] : [];
      }).sort((a, b) => b.date.localeCompare(a.date)) };
    },
  },
  {
    ...common, scene: 'instrument:company-fundamental', source: VALUATION, supports: stock,
    adapt(data) {
      const { ticker, rows } = table(data);
      const row = rows[0];
      if (!row) throw new BaoError('not-covered', '没有近期估值');
      return {
        ticker, asOf: row.date, price: numberOf(row.close), peTtm: numberOf(row.peTTM),
        pb: numberOf(row.pbMRQ), psTtm: numberOf(row.psTTM),
      };
    },
  },
];
