/**
 * hover 图的缺口、事实纵轴与刻度不跳过。
 * @module tests/client/quote-hover-plot
 */

import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { QuoteHoverPlot } from '../../src/client/components/quote-hover-plot.tsx';
import { mount } from './helpers/kit.ts';

const LABELS = {
  average: 'Avg',
  prevClose: 'Prev close',
  open: 'Open',
  lunch: 'Lunch',
  intraday: 'Intraday',
  window: '24H',
} as const;

const PLAN = {
  mode: 'window',
  timeframe: '1',
  priceStyle: 'candles',
  from: 0,
  to: 720_000,
  limit: 4,
} as const;

describe('QuoteHoverPlot', () => {
  it('真实时间轴有缺口时分开画面积；卡头开高低进入纵轴；当前价不删整千刻度', () => {
    const bars: OHLCV[] = [
      { time: 60_000, open: 42_800, high: 43_200, low: 42_600, close: 43_000, volume: 1 },
      { time: 120_000, open: 43_000, high: 43_300, low: 42_900, close: 43_100, volume: 1 },
      { time: 600_000, open: 44_800, high: 45_100, low: 44_700, close: 44_900, volume: 1 },
      { time: 660_000, open: 44_900, high: 45_363, low: 44_720, close: 44_720, volume: 1 },
    ];
    const mounted = mount(createElement(QuoteHoverPlot, {
      bars,
      plan: PLAN,
      origin: 0,
      intervalMs: 60_000,
      width: 320,
      height: 160,
      locale: 'en',
      colorScheme: 'intl',
      trend: 'up',
      currentPrice: 44_720,
      factOpen: 42_507,
      factHigh: 45_363,
      factLow: 42_507,
      connectGaps: false,
      labels: LABELS,
    }));
    const svg = mounted.query('svg[data-testid="quote-hover-chart-svg"]');
    expect(svg).not.toBeNull();
    // 两段连续 bar → 两段面积，不在缺口上补出一条假的斜线。
    const areas = svg!.querySelectorAll('path[fill^="url(#dsh-invest-quote-area-"]');
    expect(areas).toHaveLength(2);
    // 当前价接近 45,000，刻度标签必须还在；以前直接跳过 10px 内的整千刻度。
    expect(svg!.textContent).toContain('45,000');
    // 当前价价签在绘图区内，不盖住右侧价格刻度。
    expect(mounted.query('[data-testid="quote-hover-chart-current-price"]')?.textContent).toBe('44,720.00');
  });
});
