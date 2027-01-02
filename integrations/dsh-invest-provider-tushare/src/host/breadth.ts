/**
 * 涨跌家数：按最近一个交易日全市场的 `pct_chg` 计数。
 *
 * `daily` 一次调用给全市场（约五千行）；同时计算涨跌家数与分布，不把整张表交给界面。
 *
 * @module dsh-invest-provider-tushare/host/breadth
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import type { DatasetOptions } from './datasets.ts';
import { missingTokenError, TushareError } from './errors.ts';
import { createTushareClient } from './http.ts';
import { resolveToken } from './auth.ts';
import { latestTradingRows } from './latest.ts';
import { optionalNumberOf } from './parse.ts';

/** dataset id。 */
export const MARKET_BREADTH_DATASET = 'tushare:market-breadth';

const bucketIds = ['down9', 'down7', 'down5', 'down3', 'down1', 'down0',
  'flat', 'up0', 'up1', 'up3', 'up5', 'up7', 'up9'];
const bounds = [-9, -7, -5, -3, -1, 0, 0, 1, 3, 5, 7, 9, Infinity];

function classifyError(error: unknown) {
  if (error instanceof TushareError && (error.code === 'unconfigured'
    || error.code === 'rate-limited' || error.code === 'not-covered')) return error.code;
  return undefined;
}

/** 载荷。 */
export interface MarketBreadthPayload {
  readonly total: number;
  readonly buckets: readonly { id: string; count: number }[];
  readonly rising: number;
  readonly falling: number;
  readonly flat: number;
}

/**
 * 造涨跌家数的 dataset。
 * @param options - 凭据、客户端与时钟。
 * @returns dataset。
 */
export function createBreadthDataset(options: DatasetOptions = {}): DatasetProvider {
  const client = options.client ?? createTushareClient(
    options.origin === undefined ? {} : { origin: options.origin },
  );
  return {
    id: MARKET_BREADTH_DATASET,
    title: { zh: '涨跌家数（TuShare）', en: 'Market breadth (TuShare)' },
    description: {
      zh: '最近一个交易日全市场涨/跌/平家数（需 Token）',
      en: 'Rising / falling / flat counts for the latest trading day (token required)',
    },
    minIntervalMs: 60_000,
    cacheTtlMs: 60_000,
    classifyError,
    async read(ctx: DatasetReadContext): Promise<MarketBreadthPayload> {
      const token = await resolveToken({ ...options, workspaceRoot: ctx.workspace ?? options.workspaceRoot });
      if (token === undefined) throw missingTokenError();
      const table = await latestTradingRows(client, ctx.port, {
        api: 'daily',
        token,
        signal: ctx.signal,
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      const buckets = bucketIds.map(id => ({ id, count: 0 }));
      let rising = 0;
      let falling = 0;
      let flat = 0;
      for (const row of table.rows) {
        const pct = optionalNumberOf(row['pct_chg'], 'daily 的 pct_chg');
        if (pct === undefined) continue;
        const index = pct === 0 ? 6 : bounds.findIndex(bound => pct <= bound);
        buckets[index]!.count++;
        if (pct > 0) rising += 1;
        else if (pct < 0) falling += 1;
        else flat += 1;
      }
      const total = rising + falling + flat;
      if (!total) throw new TushareError(table.rows.length ? 'upstream-error' : 'not-covered', 'No daily percentage changes');
      return { rising, falling, flat, total, buckets };
    },
  };
}

/** daily 的成交额单位是千元，按同一证券代码补名称与行业。 */
export function createHeatDataset(options: DatasetOptions = {}): DatasetProvider {
  const client = options.client ?? createTushareClient({ origin: options.origin });
  return {
    id: 'tushare:a-share-heat',
    title: { zh: 'A 股盘后热力图', en: 'A-share end-of-day heatmap' },
    description: { zh: '最近交易日成交额与行业（需 Token）', en: 'Latest daily turnover by industry (token required)' },
    minIntervalMs: 300_000,
    cacheTtlMs: 300_000,
    maxBytes: 2 * 1024 * 1024,
    classifyError,
    async read({ port, signal, workspace }) {
      const token = await resolveToken({ ...options, workspaceRoot: workspace ?? options.workspaceRoot });
      if (!token) throw missingTokenError();
      const [daily, stocks] = await Promise.all([
        latestTradingRows(client, port, { api: 'daily', token, signal, now: options.now }),
        client.call(port, { api: 'stock_basic', signal, params: { list_status: 'L' },
          fields: ['ts_code', 'name', 'industry'], token }),
      ]);
      const byCode = new Map(stocks.rows.map(row => [row.ts_code, row]));
      const rows = daily.rows.flatMap(row => {
        const stock = byCode.get(row.ts_code);
        if (typeof row.ts_code !== 'string' || !/^\d{6}\.(SH|SZ|BJ)$/u.test(row.ts_code)
          || typeof stock?.name !== 'string' || !stock.name.trim()) return [];
        const price = optionalNumberOf(row.close, 'close');
        const amount = optionalNumberOf(row.amount, 'amount');
        const changePct = optionalNumberOf(row.pct_chg, 'pct_chg');
        if (!price || price < 0 || !amount || amount < 0 || changePct === undefined) return [];
        return [{ ticker: row.ts_code.slice(0, 6), name: stock.name, price, changePct, amount: amount * 1000,
          industry: typeof stock.industry === 'string' ? stock.industry : '' }];
      }).sort((a, b) => b.amount - a.amount);
      if (!rows.length) throw new TushareError(daily.rows.length ? 'upstream-error' : 'not-covered', 'No daily stock quotes');
      const day = daily.rows[0]?.trade_date;
      const tradeDate = typeof day === 'string' && /^\d{8}$/.test(day)
        ? day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6) : undefined;
      return { rows, total: daily.rows.length, tradeDate };
    },
  };
}
