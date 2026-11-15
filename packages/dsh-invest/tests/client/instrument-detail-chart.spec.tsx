/**
 * 详情页中间的 K 线块:加载/空/失败、周期切换与重建、主题切换。
 *
 * 不真的执行 Vela —— `createChart` 是注入口,测试只记录它收到的 bars 与主题。
 * 真实 Vela 的装配由 e2e 在浏览器里证明。
 */

import { describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { InstrumentDetailChart, type DetailChartOptions } from '../../src/client/components/instrument-detail-chart.tsx';
import { flush, mount } from './helpers/kit.ts';

function barsOf(count = 3): OHLCV[] {
  return Array.from({ length: count }, (_, index) => ({
    time: 1_700_000_000_000 + index * 86_400_000,
    open: 100 + index,
    high: 102 + index,
    low: 99 + index,
    close: 101 + index,
    volume: 10 + index,
  }));
}

function fakeChart() {
  const destroy = vi.fn();
  const setTheme = vi.fn();
  const openSettings = vi.fn();
  const addIndicator = vi.fn();
  const availableIndicators = vi.fn(async () => [
    { type: 'sma', title: 'Simple Moving Average', supported: true, present: false },
    { type: 'rsi', title: 'Relative Strength Index', supported: false, present: false },
  ]);
  return {
    destroy,
    setTheme,
    openSettings,
    addIndicator,
    availableIndicators,
    handle: { destroy, setTheme, openSettings, addIndicator, availableIndicators },
  };
}

describe('InstrumentDetailChart', () => {
  test('先显示加载,拿到 bars 后交付给建图口;默认周期是日 K', async () => {
    const loadBars = vi.fn(async () => barsOf());
    const made = fakeChart();
    const createChart = vi.fn((_container: HTMLElement, _options: DetailChartOptions) => made.handle);
    const view = mount(
      <InstrumentDetailChart
        symbol="binance:BTCUSDT"
        locale="zh"
        loadBars={loadBars}
        createChart={createChart}
      />,
    );
    expect(view.query('[data-testid="instrument-detail-chart-loading"]')).not.toBeNull();
    await flush(async () => { await Promise.resolve(); });
    expect(loadBars).toHaveBeenCalledWith('binance:BTCUSDT', 'D');
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(createChart.mock.calls[0]?.[1]).toMatchObject({
      symbol: 'binance:BTCUSDT',
      timeframe: 'D',
    });
    expect(createChart.mock.calls[0]?.[1].data).toHaveLength(3);
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-status')).toBe('ready');
    expect(view.query('[data-testid="instrument-detail-chart-loading"]')).toBeNull();
    view.unmount();
    expect(made.destroy).toHaveBeenCalled();
  });

  test('切周期会重取 bars 并重建图(旧图先销毁)', async () => {
    const loadBars = vi.fn(async () => barsOf());
    const first = fakeChart();
    const second = fakeChart();
    const createChart = vi.fn()
      .mockReturnValueOnce(first.handle)
      .mockReturnValueOnce(second.handle);
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" loadBars={loadBars} createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    act(() => {
      (view.query('[data-testid="instrument-detail-period-60"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(loadBars).toHaveBeenLastCalledWith('binance:BTCUSDT', '60');
    expect(first.destroy).toHaveBeenCalled();
    expect(createChart).toHaveBeenCalledTimes(2);
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-period')).toBe('60');
    view.unmount();
  });

  test('周期条右侧:齿轮开 Vela 设置,指标菜单只列支持的指标', async () => {
    const made = fakeChart();
    const view = mount(
      <InstrumentDetailChart
        symbol="binance:BTCUSDT"
        locale="zh"
        loadBars={async () => barsOf()}
        createChart={() => made.handle}
      />,
    );
    await flush(async () => { await Promise.resolve(); });

    act(() => {
      (view.query('[data-testid="instrument-detail-settings"]') as HTMLButtonElement).click();
    });
    expect(made.openSettings).toHaveBeenCalledTimes(1);

    act(() => {
      (view.query('[data-testid="instrument-detail-indicators"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(made.availableIndicators).toHaveBeenCalledTimes(1);
    expect(view.query('[data-testid="instrument-detail-indicator-sma"]')).not.toBeNull();
    // 不支持的指标不画成可点的行。
    expect(view.query('[data-testid="instrument-detail-indicator-rsi"]')).toBeNull();

    act(() => {
      (view.query('[data-testid="instrument-detail-indicator-sma"]') as HTMLButtonElement).click();
    });
    expect(made.addIndicator).toHaveBeenCalledWith('sma');
    expect(view.query('[data-testid="instrument-detail-indicator-menu"]')).toBeNull();
    view.unmount();
  });

  test('失败给可重试的说明,重试后再画', async () => {
    const loadBars = vi.fn()
      .mockRejectedValueOnce(new Error('上游不可用'))
      .mockResolvedValueOnce(barsOf());
    const made = fakeChart();
    const view = mount(
      <InstrumentDetailChart
        symbol="binance:BTCUSDT"
        locale="zh"
        loadBars={loadBars}
        createChart={() => made.handle}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="instrument-detail-chart-error"]')?.textContent).toContain('上游不可用');
    act(() => {
      (view.query('[data-testid="instrument-detail-chart-retry"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(loadBars).toHaveBeenCalledTimes(2);
    expect(view.query('[data-testid="instrument-detail-chart-error"]')).toBeNull();
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-status')).toBe('ready');
    view.unmount();
  });

  test('没有 K 线时给空态,不建空图', async () => {
    const createChart = vi.fn();
    const view = mount(
      <InstrumentDetailChart
        symbol="binance:BTCUSDT"
        locale="zh"
        loadBars={async () => []}
        createChart={createChart}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="instrument-detail-chart-empty"]')?.textContent).toContain('还没有 K 线');
    expect(createChart).not.toHaveBeenCalled();
    view.unmount();
  });
});
