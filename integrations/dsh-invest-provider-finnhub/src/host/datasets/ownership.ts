/** 股东、内部人与披露 dataset。 */

import type { JsonDatasetSpec } from './factory.ts';
import { limitParam, symbolParam } from './factory.ts';
import { numberOf, recordOf, textOf } from '../parse.ts';

/** 内部人交易的一行。 */
export interface InsiderRow {
  readonly name: string;
  readonly transactionDate?: string;
  readonly filingDate?: string;
  readonly transactionCode?: string;
  readonly share?: number;
  readonly change?: number;
  readonly transactionPrice?: number;
}

/**
 * `/stock/insider-transactions` → 行。
 * @param body - 上游 JSON（`{ data: [...] }`）。
 * @param limit - 最多几行。
 * @returns 按交易日期倒序的行。
 */
export function insiderRowsOf(body: unknown, limit: number): readonly InsiderRow[] {
  const data = recordOf(body)?.['data'];
  if (!Array.isArray(data)) throw new Error('Finnhub 内部人交易响应缺 data 数组');
  const rows: InsiderRow[] = [];
  for (const value of data) {
    const record = recordOf(value);
    if (record === undefined) continue;
    const name = textOf(record['name']);
    if (name === undefined) continue;
    const transactionDate = textOf(record['transactionDate']);
    const filingDate = textOf(record['filingDate']);
    const transactionCode = textOf(record['transactionCode']);
    const share = numberOf(record['share']);
    const change = numberOf(record['change']);
    const transactionPrice = numberOf(record['transactionPrice']);
    rows.push({
      name,
      ...(transactionDate === undefined ? {} : { transactionDate }),
      ...(filingDate === undefined ? {} : { filingDate }),
      ...(transactionCode === undefined ? {} : { transactionCode }),
      ...(share === undefined ? {} : { share }),
      ...(change === undefined ? {} : { change }),
      ...(transactionPrice === undefined ? {} : { transactionPrice }),
    });
  }
  rows.sort((left, right) => ((left.transactionDate ?? '') < (right.transactionDate ?? '') ? 1 : -1));
  return rows.slice(0, limit);
}

const insiderTransactions: JsonDatasetSpec = {
  id: 'finnhub:insider-transactions',
  title: { zh: '内部人交易', en: 'Insider transactions' },
  description: {
    zh: 'Finnhub 的内部人买卖披露（Form 3/4/5），按交易日期倒序。',
    en: 'Finnhub insider filings (Form 3/4/5), newest transaction first.',
  },
  path: '/stock/insider-transactions',
  symbol: 'stock',
  params: {
    ticker: { type: 'string', description: '美股代码，如 AAPL' },
    limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多几条，缺省 100' },
  },
  query: (params) => ({ symbol: symbolParam(params, 'stock') }),
  take: (body, params) => ({ rows: insiderRowsOf(body, limitParam(params, 100, 100)) }),
};

export function ownershipDatasets(): readonly JsonDatasetSpec[] {
  return [insiderTransactions];
}
