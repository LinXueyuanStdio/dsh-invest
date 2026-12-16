/**
 * hover 小图在窄幅里按目标根数聚合，显示周期随原始根数变粗，高低价保持。
 * @module tests/client/quote-chart-display
 */

import { describe, expect, it } from 'vitest';
import type { OHLCV } from '@luxalgo/vela';
import { aggregateBars, QUOTE_HOVER_DISPLAY_BARS, quoteHoverDisplayOf } from '../../src/client/quote-chart-display.ts';

const NOW = Date.parse('2026-12-16T11:00:00+08:00');

function series(count: number, intervalMs: number, end: number): OHLCV[] {
  return Array.from({ length: count }, (_, index) => {
    const time = end - (count - index) * intervalMs;
    const close = 100 + index * 0.1;
    return { time, open: close - 0.5, high: close + 1, low: close - 1, close, volume: 2 };
  });
}

describe('quoteHoverDisplayOf', () => {
  it('24h / 1m 的 1440 根按 6 分钟聚合成 240 根，显示窗口还是完整的 24h', () => {
    const bars = series(1440, 60_000, NOW);
    const result = quoteHoverDisplayOf(bars, {
      mode: 'window',
      timeframe: '1',
      priceStyle: 'candles',
      from: NOW - 24 * 60 * 60_000,
      to: NOW,
      limit: 1440,
    });
    expect(result.timeframe).toBe('6');
    expect(result.intervalMs).toBe(6 * 60_000);
    expect(result.bars).toHaveLength(QUOTE_HOVER_DISPLAY_BARS);
    expect(result.bars[0]?.time).toBe(NOW - 24 * 60 * 60_000);
    expect(result.bars[0]?.open).toBe(bars[0]?.open);
    expect(result.bars.at(-1)?.close).toBe(bars.at(-1)?.close);
    expect(Math.max(...result.bars.map((bar) => bar.high))).toBe(Math.max(...bars.map((bar) => bar.high)));
    expect(Math.min(...result.bars.map((bar) => bar.low))).toBe(Math.min(...bars.map((bar) => bar.low)));
  });

  it('日内 332 根按 2 分钟聚合，仍覆盖整场分时', () => {
    const bars = series(332, 60_000, NOW);
    const result = quoteHoverDisplayOf(bars, {
      mode: 'intraday',
      timeframe: '1',
      priceStyle: 'line',
      from: NOW - 332 * 60_000,
      to: NOW,
      limit: 334,
    });
    expect(result.timeframe).toBe('2');
    expect(result.bars).toHaveLength(166);
    expect(result.bars.at(-1)?.time).toBe(NOW - 2 * 60_000);
  });

  it('本来就不超过目标根数时保留原周期和根数', () => {
    const bars = series(60, 60_000, NOW);
    const result = quoteHoverDisplayOf(bars, {
      mode: 'recent',
      timeframe: '1',
      priceStyle: 'candles',
      from: NOW - 60 * 60_000,
      to: NOW,
      limit: 60,
    });
    expect(result.timeframe).toBe('1');
    expect(result.bars).toHaveLength(60);
  });
});

describe('aggregateBars', () => {
  it('桶起点的 open 与末根的 close、桶内高低与成交量', () => {
    const origin = NOW;
    const bars: OHLCV[] = [
      { time: origin, open: 10, high: 12, low: 9, close: 11, volume: 2 },
      { time: origin + 60_000, open: 11, high: 15, low: 10, close: 14, volume: 3 },
      { time: origin + 120_000, open: 14, high: 14.5, low: 13, close: 13.5, volume: 5 },
    ];
    expect(aggregateBars(bars, 120_000, origin)).toEqual([
      { time: origin, open: 10, high: 15, low: 9, close: 14, volume: 5 },
      { time: origin + 120_000, open: 14, high: 14.5, low: 13, close: 13.5, volume: 5 },
    ]);
  });
});
