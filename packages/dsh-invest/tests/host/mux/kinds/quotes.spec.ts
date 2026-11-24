/**
 * 自选报价 kind：合并键、节流下限、上游更慢时如实更慢。
 * @module tests/host/mux/kinds/quotes
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQuotesPlanner, normalizeQuotesKey, QUOTES_KIND_INFO } from '../../../../src/host/mux/kinds/quotes.ts';
import type { WatchlistQuote, WatchlistQuoteResult, WatchlistScope } from '../../../../src/shared/watchlist.ts';
import type { MuxOpenRequest, MuxSink } from '../../../../src/host/mux/server.ts';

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

const WORKSPACE: WatchlistScope = { kind: 'workspace', workspace: '/ws' };

afterEach(() => { vi.useRealTimers(); });

describe('key 归一', () => {
  test('ids 去重并排序：顺序不进身份', () => {
    expect(normalizeQuotesKey({ ids: ['b', 'a', 'b'] })).toEqual({ ids: ['a', 'b'], refreshSec: 5, global: false });
    expect(normalizeQuotesKey({ ids: ['b', 'a'] })).toEqual(normalizeQuotesKey({ ids: ['a', 'b'] }));
  });

  test('refreshSec 夹在 1..300；global 只认布尔', () => {
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 0 }).refreshSec).toBe(1);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 10_000 }).refreshSec).toBe(300);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 7.6 }).refreshSec).toBe(8);
    expect(normalizeQuotesKey({ ids: ['a'], global: true }).global).toBe(true);
    expect(() => normalizeQuotesKey({ ids: ['a'], global: 'yes' })).toThrow();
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
  test('先读一次，之后按 refreshSec；身份含排序后的 ids 与节奏', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (_scope: WatchlistScope, _ids: readonly string[]): Promise<WatchlistQuoteResult> => ({
      ok: true, quotes: [QUOTE('a', 1)],
    }));
    const planner = createQuotesPlanner({ scopeOf: async () => WORKSPACE, read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['b', 'a'], refreshSec: 2 }, rec.sink));
    expect(plan.identity).toBe('quotes\u0000s1\u00002000\u0000a,b');

    const handle = await plan.open(rec.sink);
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
    const planner = createQuotesPlanner({ scopeOf: async () => WORKSPACE, read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'], refreshSec: 1 }, rec.sink));
    const handle = await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);

    // 三次节拍都没等到上游：仍然只有一次在飞。
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);

    release?.({ ok: true, quotes: [QUOTE('a', 9)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 9)] }]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    handle.stop();
  });

  test('没配行情来源 → not-implemented 帧；读抛错 → upstream-error 帧；订阅都还在', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<WatchlistQuoteResult> => ({ ok: false, code: 'quote-source-missing', message: '没有来源' }));
    const planner = createQuotesPlanner({ scopeOf: async () => WORKSPACE, read });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'] }, rec.sink));
    await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.errors).toEqual(['not-implemented']);

    const boom = createQuotesPlanner({
      scopeOf: async () => WORKSPACE,
      read: async () => { throw new Error('boom'); },
    });
    const rec2 = recorder();
    const plan2 = await boom(request({ ids: ['a'] }, rec2.sink));
    await plan2.open(rec2.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(rec2.errors).toEqual(['upstream-error']);
  });

  test('全局自选与工作区自选是两条身份', async () => {
    const seen: Array<[string | undefined, boolean]> = [];
    const planner = createQuotesPlanner({
      scopeOf: async (sessionId, global) => {
        seen.push([sessionId, global]);
        return global ? { kind: 'global' } : WORKSPACE;
      },
      read: async () => ({ ok: true, quotes: [] }),
    });
    const a = await planner(request({ ids: ['a'] }, recorder().sink));
    const b = await planner(request({ ids: ['a'], global: true }, recorder().sink));
    expect(a.identity).not.toBe(b.identity);
    expect(seen).toEqual([['s1', false], ['s1', true]]);
  });

  test('refreshSec 进身份：偏好不同的两个页面不共用一个节奏', async () => {
    const planner = createQuotesPlanner({
      scopeOf: async () => WORKSPACE,
      read: async () => ({ ok: true, quotes: [] }),
    });
    const fast = await planner(request({ ids: ['a'], refreshSec: 5 }, recorder().sink));
    const slow = await planner(request({ ids: ['a'], refreshSec: 60 }, recorder().sink));
    expect(fast.identity).not.toBe(slow.identity);
  });
});
