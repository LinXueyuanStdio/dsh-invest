/**
 * 自选报价 kind：合并键、节流下限、上游更慢时如实更慢。
 * @module tests/host/mux/kinds/quotes
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQuotesPlanner, normalizeQuotesKey, QUOTES_KIND_INFO } from '../../../../src/host/mux/kinds/quotes.ts';
import type { WatchlistQuote, WatchlistQuoteResult } from '../../../../src/shared/watchlist.ts';
import type { MuxOpenRequest, MuxSink } from '../../../../src/host/mux/server.ts';
import { createQuoteService } from '../../../../src/host/quotes/service.ts';

function recorder(): { sink: MuxSink; frames: unknown[]; errors: string[]; asOf: number[] } {
  const frames: unknown[] = [];
  const errors: string[] = [];
  const asOf: number[] = [];
  return {
    frames,
    errors,
    asOf,
    sink: {
      push(payload, meta) {
        frames.push(payload);
        if (meta?.asOf !== undefined) asOf.push(meta.asOf);
        return true;
      },
      status() {},
      error(code) { errors.push(code); },
    },
  };
}

function request(key: unknown, sink: MuxSink, sessionId = 's1'): MuxOpenRequest {
  return { kind: 'quotes', key, sessionId, sink, signal: new AbortController().signal };
}

const QUOTE = (id: string, price: number): WatchlistQuote => ({
  instrumentId: id, price, fetchedAt: 1,
} as unknown as WatchlistQuote);

afterEach(() => { vi.useRealTimers(); });

describe('key 归一', () => {
  test('ids 去重并排序：顺序不进身份；没有 global', () => {
    expect(normalizeQuotesKey({ ids: ['b', 'a', 'b'] })).toEqual({ ids: ['a', 'b'], refreshSec: 5 });
    expect(normalizeQuotesKey({ ids: ['b', 'a'] })).toEqual(normalizeQuotesKey({ ids: ['a', 'b'] }));
    expect(normalizeQuotesKey({ ids: ['a'], global: true })).toEqual({ ids: ['a'], refreshSec: 5 });
  });

  test('refreshSec 夹在 1..300', () => {
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 0 }).refreshSec).toBe(1);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 10_000 }).refreshSec).toBe(300);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 7.6 }).refreshSec).toBe(8);
  });

  test('空 ids、坏元素、超批量一律 bad-args', () => {
    for (const bad of [undefined, [], { ids: [] }, { ids: [''] }, { ids: ['a', 1] }, { ids: ['a'], refreshSec: 'x' }]) {
      expect(() => normalizeQuotesKey(bad)).toThrow();
    }
  });

  test('目录项是 latest 的 quotes', () => {
    expect(QUOTES_KIND_INFO).toMatchObject({ id: 'quotes', delivery: 'latest', key: 'structured' });
  });
});

describe('轮询与合并', () => {
  test('先读一次，之后按 refreshSec；身份含工作区、排序后的 ids 与节奏', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (_ids: readonly string[]): Promise<WatchlistQuoteResult> => ({
      ok: true, quotes: [QUOTE('a', 1)],
    }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['b', 'a'], refreshSec: 2 }, rec.sink));
    expect(plan.identity).toBe('quotes\u0000/ws\u00002000\u0000a,b');

    const handle = await plan.open(rec.sink);
    expect(read).toHaveBeenCalledWith(['a', 'b'], { workspace: '/ws' });
    expect(handle.mode).toBe('poll');
    expect(handle.intervalMs).toBe(2_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 1)] }]);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).toHaveBeenCalledTimes(2);
    handle.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  test('上游比设置慢：跳过这一拍，不并发再发一次', async () => {
    vi.useFakeTimers();
    let release: ((result: WatchlistQuoteResult) => void) | undefined;
    const read = vi.fn(async (): Promise<WatchlistQuoteResult> => new Promise((resolve) => { release = resolve; }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'], refreshSec: 1 }, rec.sink));
    const handle = await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);

    release?.({ ok: true, quotes: [QUOTE('a', 9)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 9)] }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    handle.stop();
  });

  test('读失败只发 upstream-error 帧，订阅还在', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<WatchlistQuoteResult> => ({ ok: false, code: 'quote-failed', message: '没有来源' }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'] }, rec.sink));
    await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.errors).toEqual(['upstream-error']);
  });

  test('refreshSec 进身份：偏好不同的两个页面不共用一个节奏', async () => {
    const planner = createQuotesPlanner({
      workspaceOf: async () => '/ws',
      read: async () => ({ ok: true, quotes: [] }),
    });
    const fast = await planner(request({ ids: ['a'], refreshSec: 5 }, recorder().sink));
    const slow = await planner(request({ ids: ['a'], refreshSec: 60 }, recorder().sink));
    expect(fast.identity).not.toBe(slow.identity);
  });
});


describe('quotes kind × QuoteService', () => {
  test('批量 + ticker + missing 只出一帧', async () => {
    vi.useFakeTimers();
    const service = createQuoteService({
      facetOf: (venue) => venue === 'a'
        ? { caps: {}, quote: async () => ({ rows: [{ instrumentId: 'a:1', price: 6, timestamp: 1 }], asOf: 1 }) }
        : undefined,
      aggregator: { read: async () => ({ rows: [{ instrumentId: 'b:1', price: 7, timestamp: 2 }], asOf: 2 }) },
      portFor: async () => ({}) as never,
    });
    const planner = createQuotesPlanner({
      workspaceOf: async () => '/ws',
      read: (ids, options) => service.read(ids, options),
    });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a:1', 'b:1', 'c:1'] }, rec.sink));
    const handle = await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.frames).toHaveLength(1);
    expect((rec.frames[0] as { quotes: Array<{ instrumentId: string }> }).quotes.map((one) => one.instrumentId))
      .toEqual(['a:1', 'b:1']);
    handle.stop();
  });
});
