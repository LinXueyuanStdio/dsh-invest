/** 财报、一致预期与日历 dataset。 */

import type { JsonDatasetSpec } from './factory.ts';
import { limitParam, symbolParam } from './factory.ts';
import { numberOf, recordOf, textOf } from '../parse.ts';

/** 财报惊喜的一行。 */
export interface EarningsRow {
  readonly period: string;
  readonly year?: number;
  readonly quarter?: number;
  readonly actual?: number;
  readonly estimate?: number;
  readonly surprise?: number;
  readonly surprisePercent?: number;
}

/**
 * `/stock/earnings` → 行。
 * @param body - 上游 JSON（对象数组）。
 * @param limit - 最多几行。
 * @returns 按报告期倒序的行。
 */
export function earningsRowsOf(body: unknown, limit: number): readonly EarningsRow[] {
  if (!Array.isArray(body)) throw new Error('Finnhub 财报惊喜响应不是数组');
  const rows: EarningsRow[] = [];
  for (const value of body) {
    const record = recordOf(value);
    if (record === undefined) continue;
    const period = textOf(record['period']);
    if (period === undefined) continue;
    const year = numberOf(record['year']);
    const quarter = numberOf(record['quarter']);
    const actual = numberOf(record['actual']);
    const estimate = numberOf(record['estimate']);
    const surprise = numberOf(record['surprise']);
    const surprisePercent = numberOf(record['surprisePercent']);
    rows.push({
      period,
      ...(year === undefined ? {} : { year }),
      ...(quarter === undefined ? {} : { quarter }),
      ...(actual === undefined ? {} : { actual }),
      ...(estimate === undefined ? {} : { estimate }),
      ...(surprise === undefined ? {} : { surprise }),
      ...(surprisePercent === undefined ? {} : { surprisePercent }),
    });
  }
  rows.sort((left, right) => (left.period < right.period ? 1 : left.period > right.period ? -1 : 0));
  return rows.slice(0, limit);
}

/** 分析师评级的一行。 */
export interface RecommendationRow {
  readonly period: string;
  readonly strongBuy?: number;
  readonly buy?: number;
  readonly hold?: number;
  readonly sell?: number;
  readonly strongSell?: number;
}

/**
 * `/stock/recommendation` → 行。
 * @param body - 上游 JSON（对象数组）。
 * @returns 按报告期倒序的行。
 */
export function recommendationRowsOf(body: unknown): readonly RecommendationRow[] {
  if (!Array.isArray(body)) throw new Error('Finnhub 分析师评级响应不是数组');
  const rows: RecommendationRow[] = [];
  for (const value of body) {
    const record = recordOf(value);
    if (record === undefined) continue;
    const period = textOf(record['period']);
    if (period === undefined) continue;
    const strongBuy = numberOf(record['strongBuy']);
    const buy = numberOf(record['buy']);
    const hold = numberOf(record['hold']);
    const sell = numberOf(record['sell']);
    const strongSell = numberOf(record['strongSell']);
    rows.push({
      period,
      ...(strongBuy === undefined ? {} : { strongBuy }),
      ...(buy === undefined ? {} : { buy }),
      ...(hold === undefined ? {} : { hold }),
      ...(sell === undefined ? {} : { sell }),
      ...(strongSell === undefined ? {} : { strongSell }),
    });
  }
  rows.sort((left, right) => (left.period < right.period ? 1 : left.period > right.period ? -1 : 0));
  return rows;
}

const earningsSurprises: JsonDatasetSpec = {
  id: 'finnhub:earnings-surprises',
  title: { zh: '财报惊喜', en: 'Earnings surprises' },
  description: {
    zh: 'Finnhub 的季度实际 EPS / 预期与偏离（免费档最近 4 个季度）。',
    en: 'Finnhub quarterly actual vs estimated EPS and the surprise (free tier: last 4 quarters).',
  },
  path: '/stock/earnings',
  symbol: 'stock',
  params: {
    ticker: { type: 'string', description: '美股代码，如 AAPL' },
    limit: { type: 'integer', minimum: 1, maximum: 20, description: '最多几期，缺省 4' },
  },
  query: (params) => ({
    symbol: symbolParam(params, 'stock'),
    limit: String(limitParam(params, 4, 20)),
  }),
  take: (body, params) => ({ rows: earningsRowsOf(body, limitParam(params, 4, 20)) }),
};

const recommendation: JsonDatasetSpec = {
  id: 'finnhub:recommendation',
  title: { zh: '分析师评级', en: 'Analyst recommendations' },
  description: {
    zh: 'Finnhub 的强买 / 买入 / 持有 / 卖出 / 强卖分布，按报告期倒序。',
    en: 'Finnhub strong-buy / buy / hold / sell / strong-sell counts, newest period first.',
  },
  path: '/stock/recommendation',
  symbol: 'stock',
  params: { ticker: { type: 'string', description: '美股代码，如 AAPL' } },
  query: (params) => ({ symbol: symbolParam(params, 'stock') }),
  take: (body) => ({ rows: recommendationRowsOf(body) }),
};

export function financialsDatasets(): readonly JsonDatasetSpec[] {
  return [earningsSurprises, recommendation];
}
