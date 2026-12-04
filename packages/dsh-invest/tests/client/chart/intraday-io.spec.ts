/**
 * 分时数据读取：结构化参数、一次请求、不拼 instrument；上一场收盘。
 *
 * @module tests/client/chart/intraday-io
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPreviousClose, readSession } from '../../../src/client/chart/intraday-series.ts';

afterEach(() => { vi.unstubAllGlobals(); });

function stub(body: unknown): { readonly calls: string[] } {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    calls.push(String(input));
    return { ok: true, status: 200, json: async () => body } as never;
  }));
  return { calls };
}

const SUBJECT = { venue: 'eastmoney.sh.stock', ticker: '600519', market: 'stock', type: 'equity' } as const;
const SESSION = { start: 1_000, end: 2_000 };

describe('readSession', () => {
  it('一次请求，结构化字段，不出现 instrument，limit 5000', async () => {
    const { calls } = stub({ ok: true, data: { bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }] } });
    const bars = await readSession(SUBJECT, SESSION);
    expect(bars).toHaveLength(1);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!, 'http://x');
    expect(url.pathname).toBe('/dsh-invest/router/history');
    expect(url.searchParams.get('venue')).toBe('eastmoney.sh.stock');
    expect(url.searchParams.get('ticker')).toBe('600519');
    expect(url.searchParams.get('market')).toBe('stock');
    expect(url.searchParams.get('type')).toBe('equity');
    expect(url.searchParams.get('timeframe')).toBe('1m');
    expect(url.searchParams.get('from')).toBe('1000');
    expect(url.searchParams.get('to')).toBe('2000');
    expect(url.searchParams.get('limit')).toBe('5000');
    expect(url.searchParams.has('instrument')).toBe(false);
  });

  it('非 2xx / ok:false 抛出可读错误', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, message: 'x' }) } as never)));
    await expect(readSession(SUBJECT, SESSION)).rejects.toThrow('x');
  });
});

describe('readPreviousClose', () => {
  it('取当地日期早于当前场的最后一根日线收盘', async () => {
    stub({
      ok: true,
      data: {
        bars: [
          { time: Date.UTC(2026, 10, 3), close: 90 },
          { time: Date.UTC(2026, 10, 4), close: 95 },
          { time: Date.UTC(2026, 10, 5), close: 100 },
        ],
      },
    });
    const clock = { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '15:00' }] } as const;
    // 当前场 11-05：11-05 的日线被排除，取 11-04。
    await expect(readPreviousClose(SUBJECT, '2026-11-05', clock)).resolves.toBe(95);
  });
});
