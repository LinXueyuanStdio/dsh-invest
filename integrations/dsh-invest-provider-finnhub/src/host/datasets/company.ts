/** 公司档案与基本面 dataset。 */

import type { JsonDatasetSpec } from './factory.ts';
import { symbolParam } from './factory.ts';
import { numberOf, recordOf, textOf } from '../parse.ts';

/**
 * `/stock/metric?metric=all` → 扁平指标表。
 * @param body - 上游 JSON（`{ metric: {...} }`）。
 * @returns 只保留有限数字与非空字符串的指标。
 */
export function metricFieldsOf(body: unknown): {
  readonly metricType?: string;
  readonly metrics: Readonly<Record<string, number | string>>;
} {
  const record = recordOf(body);
  const metric = record === undefined ? undefined : recordOf(record['metric']);
  if (metric === undefined) throw new Error('Finnhub 基础财务指标响应缺 metric 对象');
  const metrics: Record<string, number | string> = {};
  for (const [key, value] of Object.entries(metric)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      metrics[key] = value;
      continue;
    }
    const text = textOf(value);
    if (text !== undefined) metrics[key] = text;
  }
  const metricType = textOf(record?.['metricType']);
  return { ...(metricType === undefined ? {} : { metricType }), metrics };
}

/** 指标端点；既有 id 与载荷形状保持不变。 */
const companyMetrics: JsonDatasetSpec = {
  id: 'finnhub:company-metrics',
  title: { zh: '基础财务指标', en: 'Basic financial metrics' },
  description: {
    zh: 'Finnhub 的估值、利润率、52 周高低等基础指标（metric=all）。',
    en: 'Finnhub valuation, margin and 52-week metrics (metric=all).',
  },
  path: '/stock/metric',
  symbol: 'stock',
  params: { ticker: { type: 'string', description: '美股代码，如 AAPL' } },
  query: (params) => ({ symbol: symbolParam(params, 'stock'), metric: 'all' }),
  take: (body) => metricFieldsOf(body),
};

export function companyDatasets(): readonly JsonDatasetSpec[] {
  return [companyMetrics];
}

export { numberOf };
