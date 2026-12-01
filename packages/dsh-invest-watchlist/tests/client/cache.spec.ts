/**
 * 客户端缓存:文档 / 行情帧 / 字段目录的寿命与 scope 隔离,以及在途请求去重。
 */

import { describe, expect, it, vi } from 'vitest';
import { createWatchlistCache } from '../../src/client/cache.ts';

const doc = (revision: number) => ({
  document: { schemaVersion: 2, revision, createdAt: 1, updatedAt: 1, groups: [], items: [] } as never,
  revision,
  source: 'file' as const,
});
const quote = (id: string) => ({
  instrumentId: id as never,
  price: 1,
  prevClose: 1,
  pct: 0,
  chg: 0,
  providerId: 'x',
  asOf: 1,
  fetchedAt: 1,
  stale: false,
});

describe('watchlistCache', () => {
  it('文档按 scope 隔离', () => {
    const cache = createWatchlistCache();
    cache.rememberDocument('workspace', doc(3));
    expect(cache.document('workspace')?.revision).toBe(3);
    expect(cache.document('global')).toBeUndefined();
  });

  it('文档超过 documentTtlMs 后不再返回', () => {
    let now = 0;
    const cache = createWatchlistCache({ now: () => now, documentTtlMs: 1000 });
    cache.rememberDocument('workspace', doc(1));
    now = 1000;
    expect(cache.document('workspace')?.revision).toBe(1);
    now = 1001;
    expect(cache.document('workspace')).toBeUndefined();
  });

  it('行情帧按 scope 保存 rows/fields/at', () => {
    let now = 5;
    const cache = createWatchlistCache({ now: () => now, quotesTtlMs: 100 });
    cache.rememberQuotes('workspace', { quotes: [quote('cn:1')], rows: [{ id: 'cn:1' }], fields: ['price'] });
    expect(cache.quotes('workspace')).toEqual({ quotes: [quote('cn:1')], rows: [{ id: 'cn:1' }], fields: ['price'], at: 5 });
    now = 106;
    expect(cache.quotes('workspace')).toBeUndefined();
  });

  it('字段目录超过 catalogTtlMs 后不再返回', () => {
    let now = 0;
    const cache = createWatchlistCache({ now: () => now, catalogTtlMs: 10 });
    cache.rememberFields([{ id: 'turnover', kind: 'percent' } as never]);
    expect(cache.fields()?.[0]?.id).toBe('turnover');
    now = 11;
    expect(cache.fields()).toBeUndefined();
  });

  it('once 合并同 key 的在途请求，settle 后不缓存结果', async () => {
    const cache = createWatchlistCache();
    const run = vi.fn(async () => {
      await Promise.resolve();
      return 7;
    });
    const [a, b] = await Promise.all([cache.once('sources', run), cache.once('sources', run)]);
    expect([a, b]).toEqual([7, 7]);
    expect(run).toHaveBeenCalledTimes(1);
    await cache.once('sources', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('once 的失败传到所有等待者，下一次重新执行', async () => {
    const cache = createWatchlistCache();
    const failing = vi.fn(async () => { throw new Error('boom'); });
    const first = cache.once('sources', failing);
    const second = cache.once('sources', failing);
    await expect(first).rejects.toThrow('boom');
    await expect(second).rejects.toThrow('boom');
    expect(failing).toHaveBeenCalledTimes(1);
    await expect(cache.once('sources', failing)).rejects.toThrow('boom');
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('clear 清空全部条目', () => {
    const cache = createWatchlistCache();
    cache.rememberDocument('workspace', doc(1));
    cache.rememberFields([]);
    cache.clear();
    expect(cache.document('workspace')).toBeUndefined();
    expect(cache.fields()).toBeUndefined();
  });
});
