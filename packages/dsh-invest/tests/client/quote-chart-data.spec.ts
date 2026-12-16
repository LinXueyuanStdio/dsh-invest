/**
 * hover K 线的预取缓存：指针停留与卡片挂载共用同一条请求；过期后重新取。
 * @module tests/client/quote-chart-data
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OHLCV } from '@luxalgo/vela';
import { loadQuoteChartData } from '../../src/client/quote-chart-data.ts';

const source = vi.hoisted(() => ({
  venueInfoOf: vi.fn(),
  loadDetailBars: vi.fn(),
}));

vi.mock('../../src/client/chart/venue-timeframes.ts', () => ({
  venueInfoOf: source.venueInfoOf,
}));
vi.mock('../../src/client/detail-bars.ts', () => ({
  loadDetailBars: source.loadDetailBars,
}));

const NOW = Date.parse('2026-12-16T11:00:00+08:00');
const BARS: OHLCV[] = [
  { time: NOW - 120_000, open: 10, high: 11, low: 9, close: 10.5, volume: 1 },
  { time: NOW - 60_000, open: 10.5, high: 12, low: 10, close: 11.5, volume: 2 },
];

beforeEach(() => {
  source.venueInfoOf.mockReset();
  source.venueInfoOf.mockResolvedValue({
    id: 'binance',
    timeframes: ['1', 'D'],
    maxLimit: 1000,
  });
  source.loadDetailBars.mockReset();
  source.loadDetailBars.mockResolvedValue(BARS);
});

describe('loadQuoteChartData', () => {
  it('同一标的的预取与卡片挂载复用一条请求，过期后再取', async () => {
    const target = { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' } as const;
    const [first, second] = await Promise.all([
      loadQuoteChartData(target, 'en', NOW),
      loadQuoteChartData(target, 'en', NOW + 300),
    ]);
    expect(first).toBe(second);
    expect(source.venueInfoOf).toHaveBeenCalledTimes(1);
    expect(source.loadDetailBars).toHaveBeenCalledTimes(1);
    expect(source.loadDetailBars).toHaveBeenCalledWith(
      { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' },
      '1',
      expect.objectContaining({ from: NOW - 24 * 60 * 60 * 1000, to: NOW, limit: 1440 }),
    );

    const fresh = await loadQuoteChartData(target, 'en', NOW + 16_000);
    expect(fresh).not.toBe(first);
    expect(source.venueInfoOf).toHaveBeenCalledTimes(2);
    expect(source.loadDetailBars).toHaveBeenCalledTimes(2);
  });
});
