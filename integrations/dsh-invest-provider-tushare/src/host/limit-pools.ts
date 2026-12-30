import type { DatasetProvider } from 'dsh-invest';
import { resolveToken } from './auth.ts';
import type { DatasetOptions } from './datasets.ts';
import { missingTokenError, TushareError } from './errors.ts';
import { createTushareClient } from './http.ts';
import { latestTradingRows } from './latest.ts';
import { optionalNumberOf, textOf, type TushareTable } from './parse.ts';

export const LIMIT_POOLS = 'tushare:limit-pools';

function byCode(table: TushareTable, day: string) {
  const rows = new Map<string, TushareTable['rows'][number]>();
  for (const row of table.rows) {
    const code = textOf(row.ts_code);
    if (!code || row.trade_date !== day) throw new TushareError('upstream-error', 'Invalid limit-pool session');
    rows.set(code, row);
  }
  return rows;
}

function performance(changes: number[]) {
  const sorted = changes.sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) throw new TushareError('not-covered', 'No comparable daily returns');
  return {
    up: sorted.filter(v => v > 0).length,
    down: sorted.filter(v => v < 0).length,
    flat: sorted.filter(v => v === 0).length,
    avgChangePct: sorted.reduce((a, b) => a + b, 0) / n,
    medianChangePct: (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.floor(n / 2)]!) / 2,
  };
}

/** 一份盘后快照供情绪与昨日涨停表现。用日线锁定披露日，各池不能独自回退到不同日期。 */
export function createLimitPools(options: DatasetOptions = {}): DatasetProvider {
  const client = options.client ?? createTushareClient({ origin: options.origin });
  return {
    id: LIMIT_POOLS,
    title: { zh: '涨跌停与昨日涨停表现（盘后，不含 ST）', en: 'Daily price limits and follow-through, excluding ST' },
    minIntervalMs: 300_000,
    cacheTtlMs: 300_000,
    classifyError: error => error instanceof TushareError && error.code !== 'bad-args' ? error.code : undefined,
    async read({ port, signal, workspace }) {
      const token = await resolveToken({ ...options, workspaceRoot: workspace ?? options.workspaceRoot });
      if (!token) throw missingTokenError();
      const daily = await latestTradingRows(client, port, { api: 'daily', token, signal, now: options.now });
      const day = textOf(daily.rows[0]?.trade_date);
      if (!day || !/^\d{8}$/.test(day)) throw new TushareError('not-covered', 'No trading session');
      const prices = byCode(daily, day);
      const calendar = await client.call(port, { api: 'trade_cal', token, signal,
        params: { exchange: 'SSE', start_date: day, end_date: day }, fields: ['cal_date', 'pretrade_date'] });
      const previous = textOf(calendar.rows.find(row => row.cal_date === day)?.pretrade_date);
      if (!previous || !/^\d{8}$/.test(previous) || previous >= day) {
        throw new TushareError('upstream-error', 'Missing previous trading session');
      }
      const pool = async (date: string, type: 'U' | 'D' | 'Z') => byCode(await client.call(port, {
        api: 'limit_list_d', token, signal, params: { trade_date: date, limit_type: type },
        fields: ['trade_date', 'ts_code', 'limit_times'],
      }), date);
      const [up, down, broken, prior] = await Promise.all([
        pool(day, 'U'), pool(day, 'D'), pool(day, 'Z'), pool(previous, 'U'),
      ]);
      if (!up.size && !down.size && !broken.size) throw new TushareError('not-covered', 'Limits not published');
      const ladder: Record<string, number> = {};
      let maxStreak = 0;
      for (const row of up.values()) {
        const streak = optionalNumberOf(row.limit_times, 'limit_times');
        if (!streak || !Number.isInteger(streak) || streak < 1) throw new TushareError('upstream-error', 'Missing streak');
        ladder[streak] = (ladder[streak] ?? 0) + 1;
        maxStreak = Math.max(maxStreak, streak);
      }
      const changes: number[] = [];
      let promoted = 0;
      for (const code of prior.keys()) {
        if (up.has(code)) promoted++;
        const change = optionalNumberOf(prices.get(code)?.pct_chg, 'pct_chg');
        if (change !== undefined) changes.push(change);
      }
      const touched = up.size + broken.size;
      return {
        date: day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6),
        limitUp: { count: up.size }, broken: { count: broken.size }, limitDown: { count: down.size },
        yesterday: { count: prior.size, promoted, ...performance(changes) },
        sentiment: { ladder, maxStreak, promotionPct: promoted / prior.size * 100,
          breakRatePct: touched ? broken.size / touched * 100 : undefined },
      };
    },
  };
}

export function yesterdayReview(data: unknown) {
  const { date, yesterday, sentiment } = data as {
    date: string; yesterday: Record<string, number>; sentiment: { promotionPct: number };
  };
  return { date, ...yesterday, promotionPct: sentiment.promotionPct };
}
