import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { bindIntradayWorkspace } from '../../../src/client/chart/intraday-mode.ts';
import { exitIntraday } from '../../../src/client/chart/intraday-entry.ts';
import { readPreviousCloseOf } from '../../../src/client/chart/previous-close.ts';
import { INTRADAY_PRICE_STYLE as ONE, INTRADAY_5D_PRICE_STYLE as FIVE } from '../../../src/shared/invest/intraday.ts';

const venue = vi.hoisted(() => ({
  clock: { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }] },
  timeframes: ['1', '5', '15', '60', 'D'],
}));
vi.mock('../../../src/client/chart/venue-timeframes.ts', () => ({ venueInfoOf: async () => venue }));
vi.mock('../../../src/client/chart/previous-close.ts', () => ({ readPreviousCloseOf: vi.fn(async () => 100) }));

function events() {
  const handlers = new Map<string, (data: unknown) => void>();
  return {
    on(name: string, fn: (data: unknown) => void) {
      handlers.set(name, fn);
      return () => handlers.delete(name);
    },
    emit(name: string, data: unknown) { handlers.get(name)?.(data); },
  };
}

function fixture(style = 'line', timeframe = '60') {
  const host = document.createElement('div');
  host.innerHTML = '<div><canvas></canvas></div>';
  const features: Record<string, unknown> = { priceAxisTicks: null, keyboard: true, axisDrag: false, autoScale: false };
  const market = { symbol: 'a:one', timeframe, bars: 300 };
  const chart = {
    ...events(), market,
    renderer: {
      get: (key: string) => features[key],
      set(key: string | Record<string, unknown>, value: unknown) {
        if (typeof key === 'string') features[key] = value;
        else Object.assign(features, key);
      },
    },
    setMarket: vi.fn(async (next: { bars: number }) => { market.bars = next.bars; }),
    historyComplete: vi.fn(async () => {}),
    setVisibleRange: vi.fn(),
  };
  const cell = {
    id: 'c1', chart, host, priceStyle: style, timeframe, symbol: market.symbol,
    setTimeframe(next: string) {
      if (cell.timeframe === next) return;
      cell.timeframe = market.timeframe = next;
      chart.emit('load:start', market);
    },
    setPriceStyle(next: string) {
      if (cell.priceStyle === next) return;
      chart.emit('priceStyle:change', { from: cell.priceStyle, to: next });
      cell.priceStyle = next;
    },
  };
  const workspace = { ...events(), active: cell, cells: () => [cell], context: () => ({ host }), refreshActions: vi.fn() };
  const dispose = bindIntradayWorkspace(workspace as unknown as VelaWorkspace, {
    subject: () => ({ venue: 'a', ticker: 'one' }),
  });
  return { cell, chart, features, dispose, exit: () => exitIntraday(cell as never) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { resolve, promise };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
afterEach(() => {
  venue.timeframes = ['1', '5', '15', '60', 'D'];
  vi.restoreAllMocks();
});

describe('分时与普通画法的切换', () => {
  it('折线 → 单日 → 五日 → 返回，保留首次进入前的周期和交互配置', async () => {
    const { cell, chart, features, exit, dispose } = fixture();
    await settle();
    const wheel = () => cell.host.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', { cancelable: true, bubbles: true }));
    cell.setPriceStyle(ONE);
    await settle();
    expect(cell.timeframe).toBe('1');
    expect(wheel()).toBe(false);
    expect(features['priceAxisTicks']).toBeTypeOf('function');
    cell.setPriceStyle(FIVE);
    await settle();
    expect(cell.timeframe).toBe('5');
    expect(chart.setVisibleRange).toHaveBeenCalledTimes(2);
    exit();
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'line', timeframe: '60' });
    expect(wheel()).toBe(true);
    expect(features).toMatchObject({ priceAxisTicks: null, keyboard: true, axisDrag: false, autoScale: false });
    dispose();
  });

  it('手动换周期退出分时并保留用户选的周期，直接换画法保留当前周期', async () => {
    const { cell, features, dispose } = fixture();
    await settle();
    cell.setPriceStyle(FIVE);
    await settle();
    cell.setTimeframe('D');
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'line', timeframe: 'D' });
    cell.setPriceStyle(ONE);
    await settle();
    cell.setPriceStyle('candles');
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'candles', timeframe: '1' });
    expect(features['priceAxisTicks']).toBeNull();
    dispose();
  });

  it('同为 1m 的五日和单日互切，迟到的历史与昨收不能覆盖重新进入的单日', async () => {
    venue.timeframes = ['1', '60'];
    const { chart, cell, features, dispose } = fixture();
    await settle();
    const history = deferred<void>();
    const close = deferred<number>();
    chart.historyComplete.mockImplementationOnce(() => history.promise);
    vi.mocked(readPreviousCloseOf).mockImplementationOnce(() => close.promise);
    cell.setPriceStyle(ONE);
    await settle();
    expect(chart.setVisibleRange).not.toHaveBeenCalled();
    cell.setPriceStyle(FIVE);
    await settle();
    expect(chart.setMarket).toHaveBeenCalledWith({ bars: 1260 });
    cell.setPriceStyle(ONE);
    await settle();
    const ticks = features['priceAxisTicks'];
    close.resolve(42);
    history.resolve();
    await settle();
    expect(features['priceAxisTicks']).toBe(ticks);
    expect(chart.setVisibleRange).toHaveBeenCalledTimes(2);
    const [{ from, to }] = chart.setVisibleRange.mock.lastCall!;
    expect(to - from).toBe(330 * 60_000);
    dispose();
  });

  it('分时刚选中、元数据还在路上时改周期，后到的取景不能切回 1m', async () => {
    const { cell, chart, dispose } = fixture();
    cell.setPriceStyle(ONE);
    cell.setTimeframe('15');
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'line', timeframe: '15' });
    expect(chart.setVisibleRange).not.toHaveBeenCalled();
    dispose();
  });

  it('没有 1m 时从样式列表选分时，不会留下交互锁或替换原周期', async () => {
    venue.timeframes = ['60', 'D'];
    const { cell, features, dispose } = fixture();
    await settle();
    cell.setPriceStyle(FIVE);
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'line', timeframe: '60' });
    expect(features['keyboard']).toBe(true);
    dispose();
  });

  it('用固定种子连续切换 160 次，每一步的画法、周期和交互状态一致', async () => {
    const { cell, features, exit, dispose } = fixture();
    await settle();
    let seed = 20261226;
    let style = 'line';
    let timeframe = '60';
    let previous = { style, timeframe };
    const choices = [ONE, FIVE, 'candles', 'line', 'area', '1', '5', '15', '60', 'D', 'back'];
    for (let step = 0; step < 160; step++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const next = choices[seed % choices.length]!;
      const locked = style === ONE || style === FIVE;
      if (next === 'back') {
        if (!locked) continue;
        exit();
        ({ style, timeframe } = previous);
      } else if (venue.timeframes.includes(next)) {
        cell.setTimeframe(next);
        if (timeframe !== next && locked) style = previous.style;
        timeframe = next;
      } else {
        cell.setPriceStyle(next);
        if (next === ONE || next === FIVE) {
          if (!locked) previous = { style, timeframe };
          timeframe = next === ONE ? '1' : '5';
        }
        style = next;
      }
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      const intraday = style === ONE || style === FIVE;
      expect(cell, `step ${step}: ${next}`).toMatchObject({ priceStyle: style, timeframe });
      expect(features['keyboard']).toBe(!intraday);
      expect(features['priceAxisTicks'] !== null).toBe(intraday);
    }
    dispose();
  });

  it('改周期抢占未完成请求，即使没有第二个 load:start 也能退出', async () => {
    const { cell, chart, features, dispose } = fixture();
    const history = deferred<void>();
    chart.historyComplete.mockReturnValue(history.promise);
    await settle();
    cell.setPriceStyle(FIVE);
    await settle();
    cell.timeframe = chart.market.timeframe = '15';
    history.resolve();
    await settle();
    expect(cell).toMatchObject({ priceStyle: 'line', timeframe: '15' });
    expect(chart.setVisibleRange).not.toHaveBeenCalled();
    expect(features['priceAxisTicks']).toBeNull();
    dispose();
  });

  it('已保存的五日等历史完成再取景，销毁后不再修改图表', async () => {
    const { chart, dispose } = fixture(FIVE, '5');
    const history = deferred<void>();
    chart.historyComplete.mockReturnValue(history.promise);
    await settle();
    expect(chart.historyComplete).toHaveBeenCalled();
    expect(chart.setVisibleRange).not.toHaveBeenCalled();
    dispose();
    history.resolve();
    await settle();
    expect(chart.setVisibleRange).not.toHaveBeenCalled();
  });
});
