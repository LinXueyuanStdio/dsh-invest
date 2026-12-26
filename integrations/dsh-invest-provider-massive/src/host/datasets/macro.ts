/** 宏观经济 dataset：美联储体系的五个序列（`/fed/v1/*`）。 */

import { dateParam, integerParam, massiveId, type MassiveDatasetSpec } from './factory.ts';

const PARAMS: Record<string, unknown> = {
  limit: { type: 'number', description: '返回条数（默认 60，最多 5000）' },
  from: { type: 'string', description: '起始日期 YYYY-MM-DD' },
  to: { type: 'string', description: '结束日期 YYYY-MM-DD' },
};

function queryOf(params: Readonly<Record<string, unknown>>): Readonly<Record<string, string | number | boolean | undefined>> {
  const from = dateParam(params, 'from');
  const to = dateParam(params, 'to');
  return {
    limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 60 }),
    ...(from === undefined ? {} : { 'date.gte': from }),
    ...(to === undefined ? {} : { 'date.lte': to }),
    sort: 'date.desc',
  };
}

/** 五份宏观 dataset。 */
export function macroDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('treasury-yields'),
      title: { zh: '美国国债收益率', en: 'US Treasury yields' },
      description: {
        zh: '1 个月到 30 年的美国国债收益率曲线，1962 年起的日度序列',
        en: 'US Treasury yield curve from 1-month to 30-year maturity, daily back to 1962',
      },
      bucket: 'reference',
      path: '/fed/v1/treasury-yields',
      params: PARAMS,
      query: queryOf,
    },
    {
      id: massiveId('inflation'),
      title: { zh: '美国通胀', en: 'US inflation' },
      description: {
        zh: 'CPI、核心 CPI、PCE、核心 PCE 与 PCE 消费支出',
        en: 'CPI, core CPI, PCE, core PCE and PCE consumer spending',
      },
      bucket: 'reference',
      path: '/fed/v1/inflation',
      params: PARAMS,
      query: queryOf,
    },
    {
      id: massiveId('inflation-expectations'),
      title: { zh: '美国通胀预期', en: 'US inflation expectations' },
      description: {
        zh: '5 年 / 10 年盈亏平衡通胀率与克利夫兰联储的模型预期',
        en: '5-year and 10-year breakeven rates plus Cleveland Fed model expectations',
      },
      bucket: 'reference',
      path: '/fed/v1/inflation-expectations',
      params: PARAMS,
      query: queryOf,
    },
    {
      id: massiveId('labor-market'),
      title: { zh: '美国劳动力市场', en: 'US labour market' },
      description: {
        zh: '失业率、劳动参与率、平均时薪与非农职位空缺',
        en: 'Unemployment rate, participation rate, average hourly earnings and job openings',
      },
      bucket: 'reference',
      path: '/fed/v1/labor-market',
      params: PARAMS,
      query: queryOf,
    },
    {
      id: massiveId('funding-conditions'),
      title: { zh: '美国资金面', en: 'US funding conditions' },
      description: {
        zh: '有效联邦基金利率、目标区间、隔夜逆回购与准备金余额利率',
        en: 'Effective fed funds rate, target range, overnight reverse repo and interest on reserve balances',
      },
      bucket: 'reference',
      path: '/fed/v1/funding-conditions',
      params: PARAMS,
      query: queryOf,
    },
  ];
}
