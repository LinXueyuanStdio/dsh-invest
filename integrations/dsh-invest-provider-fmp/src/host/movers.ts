/**
 * 首页美股涨跌榜的 dataset：FMP 的两个活跃榜端点。
 *
 * 免费订阅也能读（`stock-list` 会回 402，这两个不会），各 50 条上限。
 * 一边失败只进 `unavailable`，另一边照常 —— 与行情页的海外快照同一条约定。
 *
 * @module dsh-invest-provider-fmp/host/movers
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import type { FmpAuth } from './auth.ts';
import { classifyDatasetError, datasetKey, readArray } from './datasets.ts';
import { FmpError } from './errors.ts';

/** 首页美股涨跌两榜的 dataset。 */
export const FMP_MOVERS_DATASET = 'fmp:movers';

/** 榜单的一行（与首页 `RankingPayload` 同形）。 */
export interface FmpMoverRow {
  readonly code: string;
  readonly name: string;
  readonly price: number;
  readonly changePct: number;
}

/** 载荷。 */
export interface FmpMoversPayload {
  readonly gainers: readonly FmpMoverRow[];
  readonly losers: readonly FmpMoverRow[];
  readonly unavailable?: readonly ('gainers' | 'losers')[];
}

/** 上游两个端点。 */
const GAINERS_PATH = '/biggest-gainers';
const LOSERS_PATH = '/biggest-losers';

/** 上限：上游每个榜给 50 条。 */
const MAX_LIMIT = 50;

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/** 数字或数字字符串。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/[%,]/g, '').trim();
  if (!text) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 一个活跃榜数组 → 首页的行。
 * @param payload - 上游数组。
 * @returns 缺代码、价格或涨跌幅的行已丢弃。
 */
export function moverRowsOf(payload: readonly unknown[]): FmpMoverRow[] {
  const rows: FmpMoverRow[] = [];
  for (const raw of payload) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const code = textOf(row['symbol']);
    const name = textOf(row['name']) ?? code;
    const price = numberOf(row['price']);
    const changePct = numberOf(row['changesPercentage']);
    if (code === undefined || name === undefined || price === undefined || changePct === undefined) continue;
    rows.push({ code, name, price, changePct });
  }
  return rows;
}

/** 读一个榜单；`limit` 是本地上限（上游固定 50）。 */
async function readList(
  key: string,
  ctx: DatasetReadContext,
  path: string,
  what: string,
  limit: number,
): Promise<FmpMoverRow[]> {
  const payload = await readArray(key, ctx, path, what);
  const rows = moverRowsOf(payload);
  if (payload.length && !rows.length) throw new FmpError('upstream-error', what + '没有有效行。');
  return rows.slice(0, limit);
}

/**
 * 造 `fmp:movers`。
 * @param options - 凭据解析器。
 * @returns dataset。
 */
export function createMoversDataset(options: { readonly auth: FmpAuth }): DatasetProvider {
  return {
    id: FMP_MOVERS_DATASET,
    title: { zh: 'FMP 活跃榜', en: 'FMP top movers' },
    description: {
      zh: '美股涨幅 / 跌幅活跃榜（各最多 50 条，需 Key）',
      en: 'US market biggest gainers and losers (up to 50 each, key required)',
    },
    // 免费档 250 请求/天、一次读取打两个端点：15 分钟一拍才不会被一巴掌拍死。
    minIntervalMs: 900_000,
    cacheTtlMs: 900_000,
    classifyError: classifyDatasetError,
    params: {
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `每个榜的行数，缺省 ${String(MAX_LIMIT)}` },
    },
    async read(ctx) {
      const limit = ctx.params['limit'] === undefined ? MAX_LIMIT : ctx.params['limit'];
      if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        throw Object.assign(new Error('limit 必须是 1–50 的整数'), { code: 'bad-args' });
      }
      const key = await datasetKey(options.auth, ctx);
      const settled = await Promise.allSettled([
        readList(key, ctx, GAINERS_PATH, 'FMP 涨幅榜', limit),
        readList(key, ctx, LOSERS_PATH, 'FMP 跌幅榜', limit),
      ]);
      const gainers = settled[0].status === 'fulfilled' ? settled[0].value : [];
      const losers = settled[1].status === 'fulfilled' ? settled[1].value : [];
      const unavailable: Array<'gainers' | 'losers'> = [];
      if (settled[0].status === 'rejected') unavailable.push('gainers');
      if (settled[1].status === 'rejected') unavailable.push('losers');
      if (unavailable.length === 2) {
        const first = settled.find((one) => one.status === 'rejected');
        throw first?.status === 'rejected' ? first.reason : new Error('FMP 活跃榜全部失败');
      }
      return {
        gainers,
        losers,
        ...(unavailable.length === 0 ? {} : { unavailable }),
      } satisfies FmpMoversPayload;
    },
  };
}
