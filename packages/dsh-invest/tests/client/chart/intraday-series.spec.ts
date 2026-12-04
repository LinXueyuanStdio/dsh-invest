/**
 * 分时纯函数：bar→点、VWAP、合并、时间轴、昨收中轴、事实、缓存键。
 *
 * @module tests/client/chart/intraday-series
 */

import { describe, expect, it } from 'vitest';
import {
  intradayCacheKey,
  intradayFactsOf,
  intradayScaleOf,
  mergeIntraday,
  pointsOfBars,
  sessionTimelineOf,
  vwapOf,
  type IntradayBar,
  type IntradaySeries,
} from '../../../src/shared/invest/intraday.ts';

const SHANGHAI = {
  timezone: 'Asia/Shanghai',
  sessions: [
    { open: '09:30', close: '11:30' },
    { open: '13:00', close: '15:00' },
  ],
} as const;

function bar(time: number, close: number, volume = 10, quoteVolume = close * 10): IntradayBar {
  return { time, open: close, high: close, low: close, close, volume, quoteVolume };
}

describe('pointsOfBars / vwapOf', () => {
  it('价格用 close、额用 quoteVolume；乱序去重', () => {
    const points = pointsOfBars([
      bar(2, 101, 5, 505),
      bar(1, 100, 10, 1000),
      bar(1, 100.5, 10, 1005),
    ]);
    expect(points.map((point) => [point.time, point.price, point.amount])).toEqual([
      [1, 100.5, 1005],
      [2, 101, 505],
    ]);
  });

  it('VWAP 是累计 amount/volume；没有量额的点沿用上一个', () => {
    const averages = vwapOf([
      { time: 1, price: 100, volume: 10, amount: 1000 },
      { time: 2, price: 101, volume: 10, amount: 1010 },
      { time: 3, price: 102 },
    ]);
    expect(averages).toEqual([100, 100.5, 100.5]);
  });

  it('缺 quoteVolume 时均价保持 undefined，不用 close×volume 冒充', () => {
    expect(vwapOf([{ time: 1, price: 100, volume: 10 }])).toEqual([undefined]);
  });
});

describe('mergeIntraday', () => {
  it('按 time 去重后者赢并重算均价', () => {
    const merged = mergeIntraday(
      [{ time: 1, price: 100, volume: 10, amount: 1000 }],
      [
        { time: 1, price: 101, volume: 10, amount: 1010 },
        { time: 2, price: 102, volume: 10, amount: 1020 },
      ],
    );
    expect(merged.map((point) => point.price)).toEqual([101, 102]);
    expect(merged.map((point) => point.average)).toEqual([101, 101.5]);
  });
});

describe('sessionTimelineOf', () => {
  it('A 股午休压缩：09:31 → 1/240，13:01 → 121/240', () => {
    const series: IntradaySeries = {
      points: [
        // 2026-11-05 09:31 / 13:01 上海。
        { time: Date.UTC(2026, 10, 5, 1, 31), price: 100 },
        { time: Date.UTC(2026, 10, 5, 5, 1), price: 101 },
      ],
      session: { start: Date.UTC(2026, 10, 5, 1, 30), end: Date.UTC(2026, 10, 5, 7, 0), date: '2026-11-05' },
    };
    const timeline = sessionTimelineOf(SHANGHAI, series);
    expect(timeline.totalMinutes).toBe(240);
    expect(timeline.x[0]).toBeCloseTo(1 / 240, 6);
    expect(timeline.x[1]).toBeCloseTo(121 / 240, 6);
    expect(timeline.labels.map((label) => label.text)).toContain('11:30/13:00');
    expect(timeline.labels[0]?.text).toBe('09:30');
    expect(timeline.labels.at(-1)?.text).toBe('15:00');
  });

  it('无时钟时按索引平均铺', () => {
    const timeline = sessionTimelineOf(undefined, {
      points: [{ time: 1, price: 100 }, { time: 2, price: 101 }, { time: 3, price: 102 }],
      session: { start: 0, end: 0, date: '' },
    });
    expect(timeline.x).toEqual([0, 0.5, 1]);
  });
});

describe('intradayScaleOf', () => {
  it('有昨收时上下等距', () => {
    const scale = intradayScaleOf([{ time: 1, price: 100 }, { time: 2, price: 102 }], 100);
    expect(scale.max - 100).toBeCloseTo(100 - scale.min, 6);
    expect(scale.max).toBeGreaterThan(102);
  });

  it('无昨收按范围留白', () => {
    const scale = intradayScaleOf([{ time: 1, price: 100 }, { time: 2, price: 110 }], undefined);
    expect(scale.min).toBeLessThan(100);
    expect(scale.max).toBeGreaterThan(110);
  });
});

describe('intradayFactsOf', () => {
  it('最新/涨跌/均价/量；ticker 的当日开高低优先', () => {
    const facts = intradayFactsOf({
      previousClose: 100,
      points: [
        { time: 1, price: 101, volume: 10, amount: 1010, average: 101 },
        { time: 2, price: 102, volume: 10, amount: 1020, average: 101.5 },
      ],
      session: { start: 0, end: 0, date: '2026-11-05' },
      day: { open: 100.5, high: 105, low: 99 },
    });
    expect(facts.price).toBe(102);
    expect(facts.change).toBe(2);
    expect(facts.pct).toBe(2);
    expect(facts.average).toBe(101.5);
    expect(facts.open).toBe(100.5);
    expect(facts.high).toBe(105);
    expect(facts.low).toBe(99);
    expect(facts.volume).toBe(20);
  });
});

describe('intradayCacheKey', () => {
  it('按 venue/ticker/交易日', () => {
    expect(intradayCacheKey({ venue: 'eastmoney.sh.stock', ticker: '600519' }, '2026-11-05'))
      .toBe('dsh-invest:intraday:v1:eastmoney.sh.stock:600519:2026-11-05');
  });
});
