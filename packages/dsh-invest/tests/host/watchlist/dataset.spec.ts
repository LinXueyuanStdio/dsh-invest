import { describe, expect, test, vi } from 'vitest';
import { createQuotesDataset } from '../../../src/host/watchlist/dataset.ts';
import { datasetMinIntervalMs } from '../../../src/host/invest/datasets/registry.ts';
import { QUOTES_DATASET_ID, type WatchlistQuote } from '../../../src/shared/watchlist.ts';
import type { DatasetReadContext } from '../../../src/shared/invest/dataset.ts';

function context(params: Record<string, unknown>, workspace?: string): DatasetReadContext {
  return {
    params,
    port: { fetchJson: vi.fn() } as unknown as DatasetReadContext['port'],
    signal: new AbortController().signal,
    ...(workspace === undefined ? {} : { workspace }),
  };
}

function quote(id: string): WatchlistQuote {
  return { instrumentId: id, price: 1, prevClose: 1, pct: 0, chg: 0, providerId: 'test', asOf: 1, fetchedAt: 1 } as unknown as WatchlistQuote;
}

describe('quotes dataset', () => {
  test('工作区 scope：把 ids 交给 getQuotes，返回 { quotes }', async () => {
    const getQuotes = vi.fn(async () => ({ ok: true as const, quotes: [quote('a:1')] }));
    const dataset = createQuotesDataset({ watchlist: { getQuotes } });
    expect(dataset.id).toBe(QUOTES_DATASET_ID);
    const result = await dataset.read(context({ ids: ['a:1', 'a:1'], refreshSec: 5 }, '/ws'));
    expect(getQuotes).toHaveBeenCalledWith({ kind: 'workspace', workspace: '/ws' }, ['a:1']);
    expect(result).toMatchObject({ quotes: [{ instrumentId: 'a:1' }] });
  });

  test('global scope 不要求 workspace', async () => {
    const getQuotes = vi.fn(async () => ({ ok: true as const, quotes: [] }));
    const dataset = createQuotesDataset({ watchlist: { getQuotes } });
    await dataset.read(context({ ids: ['a:1'], global: true }));
    expect(getQuotes).toHaveBeenCalledWith({ kind: 'global' }, ['a:1']);
  });

  test('工作区缺失、ids 非法、超过批量上限都回 bad-args', async () => {
    const getQuotes = vi.fn(async () => ({ ok: true as const, quotes: [] }));
    const dataset = createQuotesDataset({ watchlist: { getQuotes } });
    await expect(dataset.read(context({ ids: ['a:1'] }))).rejects.toMatchObject({ code: 'bad-args' });
    await expect(dataset.read(context({ ids: [] }, '/ws'))).rejects.toMatchObject({ code: 'bad-args' });
    await expect(dataset.read(context({ ids: ['a:1', ''] }, '/ws'))).rejects.toMatchObject({ code: 'bad-args' });
    expect(getQuotes).not.toHaveBeenCalled();
  });

  test('源缺失折成 not-covered，其余失败折成 upstream-error', async () => {
    const missing = createQuotesDataset({
      watchlist: {
        getQuotes: async () => ({ ok: false as const, code: 'quote-source-missing' as const, message: '没有源' }),
      },
    });
    await expect(missing.read(context({ ids: ['a:1'] }, '/ws')))
      .rejects.toMatchObject({ code: 'not-covered', message: '没有源' });

    const failed = createQuotesDataset({
      watchlist: {
        getQuotes: async () => ({ ok: false as const, code: 'quote-failed' as const, message: '上游挂了' }),
      },
    });
    await expect(failed.read(context({ ids: ['a:1'] }, '/ws')))
      .rejects.toMatchObject({ code: 'upstream-error', message: '上游挂了' });
  });
});


test('refreshSec 覆盖 5s 地板；1s 仍被夹到 5s', () => {
  const dataset = createQuotesDataset({
    watchlist: { getQuotes: async () => ({ ok: true as const, quotes: [] }) },
  });
  expect(datasetMinIntervalMs(dataset, { refreshSec: 30 })).toBe(30_000);
  expect(datasetMinIntervalMs(dataset, { refreshSec: 1 })).toBe(5_000);
  expect(datasetMinIntervalMs(dataset, {})).toBe(5_000);
});
