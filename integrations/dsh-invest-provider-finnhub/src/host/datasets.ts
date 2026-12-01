/**
 * 四个 dataset：财报惊喜、分析师评级、内部人交易、基础财务指标。
 *
 * Finnhub 的这些端点都按**单个代码**取，没有横截面；也没有分页（内部人交易
 * 上游一次最多 100 条）。所以参数只有 `ticker` 与一个本地截断用的 `limit`。
 *
 * @module dsh-invest-provider-finnhub/host/datasets
 */

import type { DatasetProvider, EgressPort } from 'dsh-invest';
import type { FinnhubAuthOptions } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { callFinnhub, FinnhubError } from './http.ts';
import { numberOf, recordOf, textOf } from './parse.ts';
import { finnhubSymbolOf } from './symbol.ts';
import { earningsUrl, insiderUrl, metricUrl, recommendationUrl } from './url.ts';

/** 数据集的失败码。 */
export type DatasetErrorCode =
  | 'bad-args'
  | 'rate-limited'
  | 'not-covered'
  | 'unconfigured'
  | 'upstream-error';

/** 带码的异常；核心按 `code` / `classifyError` 折成客户端错误码。 */
export class DatasetError extends Error {
  readonly code: DatasetErrorCode;

  constructor(code: DatasetErrorCode, message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 数据集 id。 */
export const DATASET_IDS = {
  earnings: 'finnhub:earnings-surprises',
  recommendation: 'finnhub:recommendation',
  insider: 'finnhub:insider-transactions',
  metrics: 'finnhub:company-metrics',
} as const;

/**
 * 参数里的代码。
 * @param params - 已规范化的参数。
 * @returns 归一后的美股代码。
 * @throws DatasetError `bad-args`。
 */
export function tickerOf(params: Readonly<Record<string, unknown>>): string {
  const raw = params['ticker'] ?? params['symbol'];
  const symbol = typeof raw === 'string' ? finnhubSymbolOf(raw) : undefined;
  if (symbol === undefined) {
    throw new DatasetError('bad-args', 'ticker 必须是美股代码，例如 AAPL');
  }
  return symbol;
}

/**
 * 参数里的条数上限。
 * @param params - 已规范化的参数。
 * @param fallback - 缺省值。
 * @param max - 上限。
 * @returns 截断后的条数。
 * @throws DatasetError `bad-args`。
 */
export function limitOf(params: Readonly<Record<string, unknown>>, fallback: number, max: number): number {
  const raw = params['limit'];
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > max) {
    throw new DatasetError('bad-args', `limit 必须是 1–${max} 的整数`);
  }
  return raw;
}

/** 把一个上游异常折成数据集错误。 */
function datasetErrorOf(error: unknown, what: string): DatasetError {
  if (error instanceof FinnhubError) {
    if (error.code === 'missing-key') return new DatasetError('unconfigured', error.message);
    if (error.code === 'rate-limited') return new DatasetError('rate-limited', `${what}：${error.message}`);
    if (error.code === 'unauthorized' || error.code === 'forbidden') {
      return new DatasetError('not-covered', `${what}：${error.message}`);
    }
  }
  return new DatasetError('upstream-error', `${what}：${error instanceof Error ? error.message : String(error)}`);
}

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
 * @throws Error 响应不是数组。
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
 * @throws Error 响应不是数组。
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
 * @throws Error 响应形状不认识（`data` 不是数组）。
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

/**
 * `/stock/metric?metric=all` → 扁平指标表。
 * @param body - 上游 JSON（`{ metric: {...} }`）。
 * @returns 只保留有限数字与非空字符串的指标。
 * @throws Error 响应形状不认识。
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

/** 数据集共用的入参。 */
interface DatasetsOptions {
  readonly auth: FinnhubAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
}

type DatasetCtx = { readonly params: Readonly<Record<string, unknown>>; readonly port: EgressPort };

/** 数据集的失败码投影。 */
export function classifyDatasetError(
  error: unknown,
): 'rate-limited' | 'not-covered' | 'unconfigured' | 'upstream-error' | undefined {
  if (error instanceof DatasetError && error.code !== 'bad-args') return error.code;
  return undefined;
}

/**
 * 造 dataset 面。
 * @param options - 认证面、令牌闸与 origin。
 * @returns 四个只读 dataset。
 */
export function finnhubDatasets(options: DatasetsOptions): readonly DatasetProvider[] {
  const request = async (ctx: DatasetCtx, url: string, what: string): Promise<unknown> => {
    try {
      return await callFinnhub({
        fetch: ctx.port.fetchJson,
        url,
        auth: options.auth,
        ...(options.gate === undefined ? {} : { gate: options.gate }),
      });
    } catch (error) {
      throw datasetErrorOf(error, what);
    }
  };

  const earnings: DatasetProvider = {
    id: DATASET_IDS.earnings,
    title: { zh: '财报惊喜', en: 'Earnings surprises' },
    description: {
      zh: 'Finnhub 的季度实际 EPS / 预期与偏离（免费档最近 4 个季度）。',
      en: 'Finnhub quarterly actual vs estimated EPS and the surprise (free tier: last 4 quarters).',
    },
    params: {
      ticker: { type: 'string', description: '美股代码，如 AAPL' },
      limit: { type: 'integer', minimum: 1, maximum: 20, description: '最多几期，缺省 4' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetCtx) {
      const ticker = tickerOf(ctx.params);
      const limit = limitOf(ctx.params, 4, 20);
      const body = await request(
        ctx,
        earningsUrl({ symbol: ticker, limit, ...(options.base === undefined ? {} : { base: options.base }) }),
        'Finnhub 财报惊喜',
      );
      return { ticker, rows: earningsRowsOf(body, limit) };
    },
  };

  const recommendation: DatasetProvider = {
    id: DATASET_IDS.recommendation,
    title: { zh: '分析师评级', en: 'Analyst recommendations' },
    description: {
      zh: 'Finnhub 的强买 / 买入 / 持有 / 卖出 / 强卖分布，按报告期倒序。',
      en: 'Finnhub strong-buy / buy / hold / sell / strong-sell counts, newest period first.',
    },
    params: { ticker: { type: 'string', description: '美股代码，如 AAPL' } },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetCtx) {
      const ticker = tickerOf(ctx.params);
      const body = await request(
        ctx,
        recommendationUrl({ symbol: ticker, ...(options.base === undefined ? {} : { base: options.base }) }),
        'Finnhub 分析师评级',
      );
      return { ticker, rows: recommendationRowsOf(body) };
    },
  };

  const insider: DatasetProvider = {
    id: DATASET_IDS.insider,
    title: { zh: '内部人交易', en: 'Insider transactions' },
    description: {
      zh: 'Finnhub 的内部人买卖披露（Form 3/4/5），按交易日期倒序。',
      en: 'Finnhub insider filings (Form 3/4/5), newest transaction first.',
    },
    params: {
      ticker: { type: 'string', description: '美股代码，如 AAPL' },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多几条，缺省 100' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetCtx) {
      const ticker = tickerOf(ctx.params);
      const limit = limitOf(ctx.params, 100, 100);
      const body = await request(
        ctx,
        insiderUrl({ symbol: ticker, ...(options.base === undefined ? {} : { base: options.base }) }),
        'Finnhub 内部人交易',
      );
      return { ticker, rows: insiderRowsOf(body, limit) };
    },
  };

  const metrics: DatasetProvider = {
    id: DATASET_IDS.metrics,
    title: { zh: '基础财务指标', en: 'Basic financial metrics' },
    description: {
      zh: 'Finnhub 的估值、利润率、52 周高低等基础指标（metric=all）。',
      en: 'Finnhub valuation, margin and 52-week metrics (metric=all).',
    },
    params: { ticker: { type: 'string', description: '美股代码，如 AAPL' } },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetCtx) {
      const ticker = tickerOf(ctx.params);
      const body = await request(
        ctx,
        metricUrl({ symbol: ticker, ...(options.base === undefined ? {} : { base: options.base }) }),
        'Finnhub 基础财务指标',
      );
      const fields = metricFieldsOf(body);
      return { ticker, ...fields };
    },
  };

  return [earnings, recommendation, insider, metrics];
}
