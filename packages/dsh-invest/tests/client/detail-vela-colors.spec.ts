import { describe, expect, test, vi } from 'vitest';
import { resolveDetailColors, subscribeDetailColors } from '../../src/client/detail-vela-colors.ts';

function chartOf(get: (key: string) => unknown, config?: unknown) {
  return {
    renderer: {
      get,
      getConfig: () => config,
      onConfigChanged: vi.fn(() => () => {}),
    },
    on: vi.fn(() => () => {}),
  };
}

describe('Vela detail colors', () => {
  test('优先 renderer.get', () => {
    const colors = resolveDetailColors(chartOf((key) => (key === 'upColor' ? '#111111' : '#222222')));
    expect(colors).toEqual({ up: '#111111', down: '#222222' });
  });

  test('get 抛错/缺值时退到 getConfig().candles', () => {
    const colors = resolveDetailColors(chartOf(() => { throw new Error('x'); }, {
      candles: { upColor: '#333333', downColor: '#444444' },
    }));
    expect(colors).toEqual({ up: '#333333', down: '#444444' });
  });

  test('都读不到时用 Vela 默认（绿涨红跌）', () => {
    expect(resolveDetailColors(undefined)).toEqual({ up: '#0ecb81', down: '#f6465d' });
    expect(resolveDetailColors(chartOf(() => undefined, {}))).toEqual({ up: '#0ecb81', down: '#f6465d' });
  });

  test('订阅 renderer 配置与 theme:changed，并一起退订', () => {
    const rendererOff = vi.fn();
    const themeOff = vi.fn();
    const chart = {
      renderer: { get: () => undefined, onConfigChanged: vi.fn(() => rendererOff) },
      on: vi.fn(() => themeOff),
    };
    const cb = vi.fn();
    const off = subscribeDetailColors(chart, cb);
    expect(chart.renderer.onConfigChanged).toHaveBeenCalledWith(cb);
    expect(chart.on).toHaveBeenCalledWith('theme:changed', cb);
    off();
    expect(rendererOff).toHaveBeenCalled();
    expect(themeOff).toHaveBeenCalled();
  });
});
