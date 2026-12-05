/**
 * 自选报价 kind：合并键、节流下限、上游更慢时如实更慢。
 * @module tests/host/mux/kinds/quotes
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQuotesDeltaProjector, createQuotesPlanner, normalizeQuotesKey, QUOTES_KIND_INFO } from '../../../../src/host/mux/kinds/quotes.ts';
import type { WatchlistQuote, WatchlistQuoteResult } from '../../../../src/shared/watchlist.ts';
import type { QuoteRowInput } from '../../../../src/shared/invest/quote.ts';
import type { MuxOpenRequest, MuxSink } from '../../../../src/host/mux/server.ts';
import { createQuoteService } from '../../../../src/host/quotes/service.ts';
import { instrumentId } from '../../../../src/shared/market/ids.ts';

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

const BASE_FIELDS = ['amount', 'chg', 'pct', 'prev-close', 'price', 'volume'];
const CONTRACT_FIELDS = ['chg', 'pct', 'prev-close', 'price'];

afterEach(() => { vi.useRealTimers(); });

describe('key 归一', () => {
  test('旧 ids：行 + 基础六字段，legacy 标记', () => {
    expect(normalizeQuotesKey({ ids: ['b', 'a', 'b'] })).toEqual({
      rows: [{ id: 'a' }, { id: 'b' }],
      fields: BASE_FIELDS,
      refreshSec: 5,
      legacy: true,
    });
    expect(normalizeQuotesKey({ ids: ['b', 'a'] })).toEqual(normalizeQuotesKey({ ids: ['a', 'b'] }));
    // 行里可以显式给场所:裸 id 的持仓靠它找源。
    const rows = normalizeQuotesKey({ rows: [{ id: 'BTC/USDT', venue: 'binance' }] });
    expect(rows.rows[0]).toEqual({ id: 'BTC/USDT', venue: 'binance' });
    expect(() => normalizeQuotesKey({ rows: [{ id: 'x', venue: '  ' }] })).toThrow(/venue/);
    expect(normalizeQuotesKey({ ids: ['a'], global: true })).toMatchObject({ rows: [{ id: 'a' }] });
    expect(normalizeQuotesKey({ ids: ['a'], delta: true })).toMatchObject({ delta: true });
    expect(() => normalizeQuotesKey({ ids: ['a'], delta: false })).toThrow(/delta/);
  });

  test('新 rows + fields：并上行契约、去重排序、market 保留', () => {
    expect(normalizeQuotesKey({
      rows: [{ id: 'b' }, { id: 'a', market: 'stock' }, { id: 'b' }],
      fields: ['turnover', 'pct', 'turnover'],
    })).toEqual({
      rows: [{ id: 'a', market: 'stock' }, { id: 'b' }],
      fields: ['chg', 'pct', 'prev-close', 'price', 'turnover'],
      refreshSec: 5,
      legacy: false,
    });
  });

  test('rows 与 ids 同时出现时 rows 优先', () => {
    expect(normalizeQuotesKey({ ids: ['a'], rows: [{ id: 'b' }] })).toMatchObject({
      rows: [{ id: 'b' }],
      legacy: false,
    });
  });

  test('refreshSec 夹在 1..300', () => {
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 0 }).refreshSec).toBe(1);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 10_000 }).refreshSec).toBe(300);
    expect(normalizeQuotesKey({ ids: ['a'], refreshSec: 7.6 }).refreshSec).toBe(8);
  });

  test('空行、坏元素、坏字段、超批量一律 bad-args', () => {
    for (const bad of [
      undefined, [], { ids: [] }, { ids: [''] }, { ids: ['a', 1] }, { ids: ['a'], refreshSec: 'x' },
      { rows: [] }, { rows: [{ id: '' }] }, { rows: [{ id: 'a', market: '' }] },
      { rows: [{ id: 'a' }], fields: ['Price'] }, { rows: [{ id: 'a' }], fields: 'price' },
      { rows: Array.from({ length: 501 }, (_, i) => ({ id: `a:${i}` })) },
      { rows: [{ id: 'a' }], fields: Array.from({ length: 65 }, (_, i) => `f${i}`) },
    ]) {
      expect(() => normalizeQuotesKey(bad)).toThrow();
    }
  });

  test('目录项是 latest 的 quotes', () => {
    expect(QUOTES_KIND_INFO).toMatchObject({ id: 'quotes', delivery: 'latest', key: 'structured' });
  });
});

describe('增量投影', () => {
  const quote = (patch: Partial<WatchlistQuote> = {}): WatchlistQuote => ({
    instrumentId: 'binance:BTCUSDT',
    price: 100,
    prevClose: 90,
    pct: 11.1,
    chg: 10,
    name: 'BTC/USDT',
    code: 'BTCUSDT',
    providerId: 'binance',
    asOf: 1_000,
    fetchedAt: 2_000,
    stale: false,
    ...patch,
  } as WatchlistQuote);

  test('首帧完整；价格变化只带该行；fetchedAt 变化不算变化', () => {
    const project = createQuotesDeltaProjector();
    const first = project({ quotes: [quote(), quote({ instrumentId: instrumentId('binance:ETHUSDT') })] }) as Record<string, unknown>;
    expect(first).toMatchObject({ seq: 0, quotes: expect.any(Array) });
    const second = project({ quotes: [
      quote({ fetchedAt: 9_999 }),
      quote({ instrumentId: instrumentId('binance:ETHUSDT'), price: 101 }),
    ] }) as Record<string, unknown>;
    expect(second).toMatchObject({ base: 0, seq: 1 });
    expect((second['delta'] as { upsert: WatchlistQuote[] }).upsert.map((one) => one.instrumentId))
      .toEqual(['binance:ETHUSDT']);
  });

  test('spark / name 单独变化也发出来；无变化时 upsert 为空', () => {
    const project = createQuotesDeltaProjector();
    project({ quotes: [quote()] });
    const spark = project({ quotes: [quote({ spark: [1, 2, 3] })] }) as Record<string, unknown>;
    expect((spark['delta'] as { upsert: WatchlistQuote[] }).upsert).toHaveLength(1);
    const name = project({ quotes: [quote({ spark: [1, 2, 3], name: 'BTC' })] }) as Record<string, unknown>;
    expect((name['delta'] as { upsert: WatchlistQuote[] }).upsert).toHaveLength(1);
    const same = project({ quotes: [quote({ spark: [1, 2, 3], name: 'BTC', fetchedAt: 42_000 })] }) as Record<string, unknown>;
    expect((same['delta'] as { upsert: WatchlistQuote[] }).upsert).toEqual([]);
  });
});

describe('轮询与合并', () => {
  test('先读一次，之后按 refreshSec；身份含工作区、排序后的行、字段与节奏', async () => {
    vi.useFakeTimers();
    const readRows = vi.fn(async (_rows: readonly QuoteRowInput[], _fields: readonly string[]): Promise<WatchlistQuoteResult> => ({
      ok: true, quotes: [QUOTE('a', 1)],
    }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', readRows });
    const rec = recorder();
    const plan = await planner(request({ rows: [{ id: 'b' }, { id: 'a' }], refreshSec: 2 }, rec.sink));
    expect(plan.identity).toBe(`quotes\u0000/ws\u00002000\u0000a\u0001,b\u0001\u0000${CONTRACT_FIELDS.join(',')}`);

    const handle = await plan.open(rec.sink);
    expect(readRows).toHaveBeenCalledWith([{ id: 'a' }, { id: 'b' }], CONTRACT_FIELDS, { workspace: '/ws' });
    expect(handle.mode).toBe('poll');
    expect(handle.intervalMs).toBe(2_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(readRows).toHaveBeenCalledTimes(1);
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 1)] }]);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(readRows).toHaveBeenCalledTimes(2);
    handle.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(readRows).toHaveBeenCalledTimes(2);
  });

  test('上游比设置慢：跳过这一拍，不并发再发一次', async () => {
    vi.useFakeTimers();
    let release: ((result: WatchlistQuoteResult) => void) | undefined;
    const readRows = vi.fn(async (): Promise<WatchlistQuoteResult> => new Promise((resolve) => { release = resolve; }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', readRows });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'], refreshSec: 1 }, rec.sink));
    const handle = await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(readRows).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(readRows).toHaveBeenCalledTimes(1);

    release?.({ ok: true, quotes: [QUOTE('a', 9)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 9)] }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(readRows).toHaveBeenCalledTimes(2);
    handle.stop();
  });

  test('读失败只发 upstream-error 帧，订阅还在', async () => {
    vi.useFakeTimers();
    const readRows = vi.fn(async (): Promise<WatchlistQuoteResult> => ({ ok: false, code: 'quote-failed', message: '没有来源' }));
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', readRows });
    const rec = recorder();
    const plan = await planner(request({ ids: ['a'] }, rec.sink));
    await plan.open(rec.sink);
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.errors).toEqual(['upstream-error']);
  });

  test('refreshSec 与 fields 都进身份：偏好/可见列不同的两个页面不共用上游', async () => {
    const planner = createQuotesPlanner({
      workspaceOf: async () => '/ws',
      readRows: async () => ({ ok: true, quotes: [] }),
    });
    const fast = await planner(request({ rows: [{ id: 'a' }], fields: ['price'], refreshSec: 5 }, recorder().sink));
    const slow = await planner(request({ rows: [{ id: 'a' }], fields: ['price'], refreshSec: 60 }, recorder().sink));
    const wide = await planner(request({ rows: [{ id: 'a' }], fields: ['price', 'turnover'], refreshSec: 5 }, recorder().sink));
    expect(fast.identity).not.toBe(slow.identity);
    expect(fast.identity).not.toBe(wide.identity);
  });

  test('planner 把窗口交给订阅工厂；handle 用工厂的 mode', async () => {
    const stop = vi.fn();
    const refresh = vi.fn();
    const openSubscription = vi.fn((input: { emit(frame: unknown, meta: { asOf: number }): void }) => {
      input.emit({ quotes: [QUOTE('a', 1)] }, { asOf: 1 });
      return { stop, refresh, mode: 'stream' as const, intervalMs: 5_000 };
    });
    const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', openSubscription } as never);
    const rec = recorder();
    const plan = await planner(request({ rows: [{ id: 'a', market: 'stock' }], fields: ['price'] }, rec.sink));
    const handle = await plan.open(rec.sink);
    expect(openSubscription).toHaveBeenCalledWith(expect.objectContaining({
      rows: [{ id: 'a', market: 'stock' }],
      fields: ['chg', 'pct', 'prev-close', 'price'],
      refreshSec: 5,
      workspace: '/ws',
    }));
    expect(rec.frames).toEqual([{ quotes: [QUOTE('a', 1)] }]);
    expect(handle.mode).toBe('stream');
    expect(handle.intervalMs).toBe(5_000);
    handle.refresh?.();
    expect(refresh).toHaveBeenCalled();
    handle.stop();
    expect(stop).toHaveBeenCalled();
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
      readRows: (rows, fields, options) => service.readRows(rows, { ...options, fields }),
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
