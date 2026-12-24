/**
 * 分时的 Vela 纯逻辑：barTransform 的昨收对称、百分比刻度。
 */
import { describe, expect, it } from 'vitest';
import type { OHLCV } from '@luxalgo/vela';
import {
  intradayBarTransform,
  intradayPriceAxisTicks,
  showIntraday5DayWindow,
} from '../../../src/client/chart/intraday-vela.ts';

type Bar = OHLCV & { prevClose?: number; quoteVolume?: number };

function bar(time: number, open: number, high: number, low: number, close: number, extra: Partial<Bar> = {}): Bar {
  return { time, open, high, low, close, volume: 1, ...extra };
}

describe('intradayBarTransform', () => {
  it('high/low 关于昨收对称，close/时间/额不变', () => {
    const raw = [
      bar(1, 100, 103, 98, 102, { prevClose: 100, quoteVolume: 1000 }),
      bar(2, 102, 110, 101, 108, { prevClose: 100, quoteVolume: 2000 }),
    ];
    const out = intradayBarTransform.full(raw) as Bar[];
    const half = 10 * 1.06;
    expect(out[0]).toMatchObject({ close: 102, time: 1, quoteVolume: 1000, prevClose: 100 });
    expect(out[0]?.high).toBeCloseTo(100 + half);
    expect(out[0]?.low).toBeCloseTo(100 - half);
    expect(out[1]?.high).toBeCloseTo(100 + half);
    expect(out[1]?.low).toBeCloseTo(100 - half);
  });

  it('没有昨收时原样返回', () => {
    const raw = [bar(1, 10, 12, 9, 11)];
    expect(intradayBarTransform.full(raw)).toEqual(raw);
  });
});

describe('intradayPriceAxisTicks', () => {
  const context = {
    mode: 'price',
    baseline: undefined,
    defaults: [{ price: 101, label: '101', major: true }, { price: 99, label: '99' }],
  } as const;

  it('按昨收算涨跌幅', () => {
    expect(intradayPriceAxisTicks(100)(context)).toEqual([
      { price: 101, label: '1.00%', major: true },
      { price: 99, label: '-1.00%' },
    ]);
  });

  it('没有昨收保留原生刻度', () => {
    expect(intradayPriceAxisTicks(undefined)(context)).toEqual(context.defaults);
  });

  it('percent 模式不抢原生刻度', () => {
    expect(intradayPriceAxisTicks(100)({ ...context, mode: 'percent' })).toBeNull();
  });

  it('副图指标的轴保持自己的数值刻度', () => {
    expect(intradayPriceAxisTicks(100)({
      ...context,
      pane: { id: 'pane-native-2', kind: 'study' },
    })).toBeNull();
  });
});

describe('showIntraday5DayWindow', () => {
  it('深度不够时先取齐对应周期，historyComplete 后再框定可见范围', async () => {
    const calls: unknown[] = [];
    let finish: (() => void) | undefined;
    const complete = new Promise<void>((resolve) => { finish = resolve; });
    const chart = {
      market: { timeframe: '60', bars: 300 },
      setMarket: async (next: unknown) => { calls.push(['market', next]); },
      historyComplete: () => complete,
      setVisibleRange: (range: unknown) => { calls.push(['range', range]); },
    };
    showIntraday5DayWindow(chart as never, { from: 10, to: 20, bars: 252, timeframe: '5' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([['market', { timeframe: '5', bars: 252, force: true }]]);
    finish?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([
      ['market', { timeframe: '5', bars: 252, force: true }],
      ['range', { from: 10, to: 20 }],
    ]);
  });

  it('已经够深就只框定可见范围', () => {
    const calls: unknown[] = [];
    const chart = {
      market: { timeframe: '5', bars: 252 },
      setMarket: async (next: unknown) => { calls.push(['market', next]); },
      setVisibleRange: (range: unknown) => { calls.push(['range', range]); },
    };
    showIntraday5DayWindow(chart as never, { from: 10, to: 20, bars: 252, timeframe: '5' });
    expect(calls).toEqual([['range', { from: 10, to: 20 }]]);
  });
});
