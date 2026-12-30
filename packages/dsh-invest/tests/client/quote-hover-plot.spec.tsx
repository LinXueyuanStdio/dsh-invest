/**
 * hover 图的缺口、纵轴自适应、0% 基准与成交量。
 * @module tests/client/quote-hover-plot
 */

import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { QuoteHoverPlot, QuoteTrendBackdrop } from '../../src/client/components/quote-hover-plot.tsx';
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

describe('QuoteTrendBackdrop', () => {
  const minute = 60_000;
  const quote = {
    key: 'index', price: 101, prevClose: 100, pct: 1, chg: 1, providerId: 'test',
    asOf: 1440 * minute, fetchedAt: 1440 * minute, stale: false,
  };

  it('股票压缩午休，盘中保留未交易的部分', () => {
    const view = mount(<QuoteTrendBackdrop quote={{
      ...quote, spark: [100, 102, 101], sparkInterval: '5m',
      sparkTimes: [0, 120 * minute, 270 * minute],
      sparkAxis: { windows: [[0, 120 * minute], [210 * minute, 330 * minute]] },
    }} />);
    const svg = view.query('svg')!;
    expect(svg.getAttribute('data-mode')).toBe('intraday');
    const line = svg.querySelector('path[fill="none"]')!;
    expect(line.getAttribute('d')).toMatch(/M0\.00 .* L60\.00 .* L90\.00 /);
    expect(svg.querySelector('circle')?.getAttribute('cx')).toBe('90');
    expect(svg.querySelector('text')).toBeNull();
    view.unmount();
  });

  it('连续行情只画末尾 24 小时，等距 5 分钟序列多取的点不参与定价轴', () => {
    const view = mount(<QuoteTrendBackdrop quote={{
      ...quote, sparkInterval: '5m', spark: [10000, ...Array(288).fill(100), 101],
    }} />);
    const svg = view.query('svg')!;
    expect(svg.getAttribute('data-mode')).toBe('window');
    expect(svg.querySelector('path[fill="none"]')?.getAttribute('d')).toMatch(/^M0\.00 43\.00 .*L120\.00 7\.00$/);
    view.unmount();
  });

  it('连续市场的断档不连线，单点不伪造走势', () => {
    const view = mount(<QuoteTrendBackdrop quote={{
      ...quote, sparkInterval: '1h', spark: [99, 100, 105, 101],
      sparkTimes: [0, 60 * minute, 1380 * minute, 1440 * minute],
    }} />);
    expect(view.queryAll('path[fill="none"]')).toHaveLength(2);
    view.unmount();
    const empty = mount(<QuoteTrendBackdrop quote={{ ...quote, spark: [101] }} />);
    expect(empty.query('svg')).toBeNull();
    empty.unmount();
  });
});

describe('QuoteHoverPlot', () => {
  it('真实时间轴有缺口时分开画面积；纵轴按可见序列；当前价不删整千刻度', () => {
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
      referencePrice: 43_000,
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
    // 左右刻度都在绘图区内：左轴价格标签在 x=4，右轴涨跌幅标签在 width-4。
    const priceLabels = [...svg!.querySelectorAll('text[data-axis="price"]')];
    const pctLabels = [...svg!.querySelectorAll('text[data-axis="pct"]')];
    expect(priceLabels.length).toBeGreaterThan(2);
    expect(pctLabels.length).toBe(priceLabels.length);
    expect(priceLabels.every((label) => label.getAttribute('x') === '4')).toBe(true);
    expect(pctLabels.every((label) => label.getAttribute('x') === '316')).toBe(true);
    // 左右轴都要有 0% 基准：右轴 0.00%，左轴对应的 43,000.00 价格。
    const zeroPct = pctLabels.find((label) => label.textContent === '0.00%');
    expect(zeroPct).toBeDefined();
    expect(priceLabels.some((label) => label.textContent === '43,000.00')).toBe(true);
    // 当前价价签必须停在 0.00% 刻度左侧，不能把 0% 标签盖住。
    const pill = svg!.querySelector('[data-testid="quote-hover-current-pill"] rect');
    expect(pill).not.toBeNull();
    const pillRight = Number(pill!.getAttribute('x')) + Number(pill!.getAttribute('width'));
    expect(pillRight).toBeLessThan(Number(zeroPct!.getAttribute('x')) - 8);
    // 交易量柱在底部，四根 bar 都有量。
    expect(svg!.querySelectorAll('[data-testid="quote-hover-volume"] rect')).toHaveLength(4);
    // 当前价价签在绘图区内，不盖住左右刻度。
    expect(mounted.query('[data-testid="quote-hover-chart-current-price"]')?.textContent).toBe('44,720.00');
  });
});
