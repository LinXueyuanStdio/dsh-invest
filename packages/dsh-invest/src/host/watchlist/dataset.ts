/**
 * 自选批量报价的 core-owned dataset：`dsh-invest:quotes`。
 *
 * `WatchlistService` 仍是取数面；这里只把 `(scope, ids)` 包成 dataset，
 * 让 `NeedBus` 的 `price/quote-batch` 不再依赖 `quotes` kind 的批量身份。
 *
 * @module dsh-invest/host/watchlist/dataset
 */

import type { DatasetProvider } from '../../shared/invest/dataset.ts';
import {
  QUOTES_DATASET_ID,
  WATCHLIST_LIMITS,
  type WatchlistQuoteResult,
  type WatchlistScope,
} from '../../shared/watchlist.ts';
import type { WatchlistService } from './service.ts';

function failureOf(result: Extract<WatchlistQuoteResult, { ok: false }>): Error {
  return Object.assign(new Error(result.message), {
    code: result.code === 'quote-source-missing' ? 'not-covered' : 'upstream-error',
  });
}

function idsOf(value: unknown): readonly string[] | string {
  if (!Array.isArray(value) || value.length === 0) return 'ids 必须是非空数组';
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '') return 'ids 只能包含非空字符串';
    if (!ids.includes(item.trim())) ids.push(item.trim());
  }
  if (ids.length > WATCHLIST_LIMITS.quoteBatch) {
    return `一次最多查 ${String(WATCHLIST_LIMITS.quoteBatch)} 只标的`;
  }
  return ids;
}

/**
 * 造批量报价 dataset。
 * @param options - 只取 `getQuotes`。
 * @returns dataset provider。
 */
export function createQuotesDataset(options: {
  readonly watchlist: Pick<WatchlistService, 'getQuotes'>;
}): DatasetProvider {
  return {
    id: QUOTES_DATASET_ID,
    plugin: 'dsh-invest',
    title: { zh: '自选报价', en: 'Quotes' },
    description: { zh: '按标的批量取最新价', en: 'Batch latest quotes' },
    minIntervalMs: 5_000,
    cacheTtlMs: 5_000,
    minIntervalOf(params) {
      const sec = params['refreshSec'];
      if (typeof sec !== 'number' || !Number.isFinite(sec)) return undefined;
      return Math.round(Math.min(300, Math.max(1, sec))) * 1_000;
    },
    async read(ctx) {
      const ids = idsOf(ctx.params['ids']);
      if (typeof ids === 'string') throw Object.assign(new Error(ids), { code: 'bad-args' });
      const global = ctx.params['global'] === true;
      if (!global && (ctx.workspace === undefined || ctx.workspace.trim() === '')) {
        throw Object.assign(new Error('workspace 为空的部署不能读工作区自选报价'), { code: 'bad-args' });
      }
      const scope: WatchlistScope = global
        ? { kind: 'global' }
        : { kind: 'workspace', workspace: ctx.workspace as string };
      const result = await options.watchlist.getQuotes(scope, ids as never);
      if (!result.ok) throw failureOf(result);
      return { quotes: result.quotes };
    },
  };
}
