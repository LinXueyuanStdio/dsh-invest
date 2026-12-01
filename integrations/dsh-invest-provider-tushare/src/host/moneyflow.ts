/**
 * 首页资金流两榜：东财口径的个股资金流（`moneyflow_dc`，转口数据）。
 *
 * 一次读取切两段：`rows` 是按净流入从大到小、`netOutflow` 是从小到大。
 * 首页两张榜的 `itemsPath` 分别就是这两个键，方向由载荷决定（场景参数里没有方向）。
 *
 * @module dsh-invest-provider-tushare/host/moneyflow
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import type { DatasetOptions } from './datasets.ts';
import { missingTokenError, TushareError } from './errors.ts';
import { createTushareClient } from './http.ts';
import { resolveToken } from './auth.ts';
import { latestTradingRows } from './latest.ts';
import { optionalNumberOf, textOf } from './parse.ts';

/** dataset id。 */
export const MONEYFLOW_DC_DATASET = 'tushare:moneyflow-dc';

/** 首页资金流榜的一行。 */
export interface MoneyflowRow {
  readonly ticker: string;
  readonly name: string;
  readonly mainNet: number;
  readonly mainPct?: number;
  readonly changePct?: number;
}

/** 载荷。 */
export interface MoneyflowPayload {
  readonly rows: readonly MoneyflowRow[];
  readonly netOutflow: readonly MoneyflowRow[];
}

/** 每段的行数上限（两张榜各 100 行够看）。 */
const MAX_LIMIT = 100;

/** 缺省行数。 */
const DEFAULT_LIMIT = 100;

/**
 * 上游一行 → 首页一行。
 * @param row - 上游行。
 * @returns 缺代码、名称或净额时 undefined。
 */
function rowOf(row: Readonly<Record<string, unknown>>): MoneyflowRow | undefined {
  const code = textOf(row['ts_code']);
  const ticker = code === undefined ? undefined : code.split('.')[0];
  const name = textOf(row['name']);
  const mainNet = optionalNumberOf(row['net_amount'], 'moneyflow_dc 的 net_amount');
  if (ticker === undefined || !/^\d{6}$/u.test(ticker) || name === undefined || mainNet === undefined) {
    return undefined;
  }
  const mainPct = optionalNumberOf(row['net_amount_rate'], 'moneyflow_dc 的 net_amount_rate');
  const changePct = optionalNumberOf(row['pct_change'], 'moneyflow_dc 的 pct_change');
  return {
    ticker,
    name,
    mainNet,
    ...(mainPct === undefined ? {} : { mainPct }),
    ...(changePct === undefined ? {} : { changePct }),
  };
}

/**
 * 造资金流两榜的 dataset。
 * @param options - 凭据、客户端与时钟。
 * @returns dataset。
 */
export function createMoneyflowDataset(options: DatasetOptions = {}): DatasetProvider {
  const client = options.client ?? createTushareClient(
    options.origin === undefined ? {} : { origin: options.origin },
  );
  return {
    id: MONEYFLOW_DC_DATASET,
    title: { zh: '个股资金流（东财口径）', en: 'Stock money flow (Eastmoney data)' },
    description: {
      zh: '最近一个交易日全市场的净流入 / 净流出排行（TuShare 转口东财；需 Token）',
      en: 'Top inflow and outflow rankings for the latest trading day (Eastmoney data via TuShare; token required)',
    },
    minIntervalMs: 60_000,
    cacheTtlMs: 60_000,
    classifyError(error) {
      if (!(error instanceof TushareError)) return undefined;
      if (error.code === 'unconfigured' || error.code === 'rate-limited' || error.code === 'not-covered') {
        return error.code;
      }
      return undefined;
    },
    params: {
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `每段行数，缺省 ${String(DEFAULT_LIMIT)}` },
    },
    async read(ctx: DatasetReadContext): Promise<MoneyflowPayload> {
      const raw = ctx.params['limit'];
      const limit = typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= MAX_LIMIT
        ? raw
        : DEFAULT_LIMIT;
      const token = await resolveToken(options);
      if (token === undefined) throw missingTokenError();
      const table = await latestTradingRows(client, ctx.port, {
        api: 'moneyflow_dc',
        token,
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      const rows: MoneyflowRow[] = [];
      for (const row of table.rows) {
        const mapped = rowOf(row);
        if (mapped !== undefined) rows.push(mapped);
      }
      const inflow = rows
        .filter((one) => one.mainNet > 0)
        .sort((left, right) => right.mainNet - left.mainNet)
        .slice(0, limit);
      const outflow = rows
        .filter((one) => one.mainNet < 0)
        .sort((left, right) => left.mainNet - right.mainNet)
        .slice(0, limit);
      return { rows: inflow, netOutflow: outflow };
    },
  };
}
