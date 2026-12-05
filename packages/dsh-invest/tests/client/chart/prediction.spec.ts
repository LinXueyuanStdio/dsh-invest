import { describe, expect, it } from 'vitest';
import { predictionAxisTicks, setPredictionAxis, venueOfChartSymbol } from '../../../src/client/chart/prediction.ts';

const ctx = (min: number, max: number, kind: 'price' | 'study' = 'price') => ({
  pane: { kind }, min, max, mode: 'price' as const,
});

describe('predictionAxisTicks', () => {
  it('非价格 pane 不接管', () => {
    expect(predictionAxisTicks(ctx(0, 1, 'study'))).toBeNull();
  });

  it('全 0–1 区间给百分比刻度并标出 50%', () => {
    const ticks = predictionAxisTicks(ctx(0.1, 0.9));
    expect(ticks?.map((tick) => tick.label)).toEqual(['25%', '50%', '75%']);
    expect(ticks?.find((tick) => tick.label === '50%')?.major).toBe(true);
  });

  it('缩放到 0.6–0.7 时不显示 50%', () => {
    const ticks = predictionAxisTicks(ctx(0.6, 0.7)) ?? [];
    expect(ticks.map((tick) => tick.label)).not.toContain('50%');
    expect(ticks.every((tick) => tick.price >= 0.6 && tick.price <= 0.7)).toBe(true);
  });

  it('把区间夹在概率边界内', () => {
    const ticks = predictionAxisTicks(ctx(-1, 2)) ?? [];
    expect(ticks[0]?.price).toBe(0);
    expect(ticks.at(-1)?.price).toBe(1);
  });

  it('非 price mode 不接管', () => {
    expect(predictionAxisTicks({ ...ctx(0, 1), mode: 'percent' })).toBeNull();
  });
});

describe('venueOfChartSymbol', () => {
  it('取第一个冒号前的小写 provider', () => {
    expect(venueOfChartSymbol('POLYMARKET:561974.1')).toBe('polymarket');
    expect(venueOfChartSymbol('BINANCE:BTCUSDT')).toBe('binance');
    expect(venueOfChartSymbol('BTCUSDT')).toBe('');
    expect(venueOfChartSymbol('CCXT.BYBIT:BTC/USDT:USDT')).toBe('ccxt.bybit');
  });
});

describe('setPredictionAxis', () => {
  it('prediction 装函数，非 prediction 恢复 null', () => {
    const calls: Array<{ feature: string; value: unknown }> = [];
    const renderer = { set: (feature: 'priceAxisTicks', value: unknown) => { calls.push({ feature, value }); } };
    setPredictionAxis(renderer, true);
    setPredictionAxis(renderer, false);
    expect(calls.map((call) => call.feature)).toEqual(['priceAxisTicks', 'priceAxisTicks']);
    expect(typeof calls[0]?.value).toBe('function');
    expect(calls[1]?.value).toBeNull();
  });
});
