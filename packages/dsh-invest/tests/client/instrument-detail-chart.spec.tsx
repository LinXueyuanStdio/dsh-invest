/**
 * 详情页 K 线块:加载/空/失败、周期切换复用同一个实例、颜色与指标/设置入口。
 *
 * 不真的执行 Vela —— `createChart` 是注入口,测试只记录它收到的参数与状态。
 * 真实 Vela、共享 Router 连接与实时 bars 由 e2e 在浏览器里证明。
 */

import { describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import type { NativeIndicatorInfo } from '@luxalgo/vela';
import {
  InstrumentDetailChart,
  type DetailChartHandle,
  type DetailChartOptions,
} from '../../src/client/components/instrument-detail-chart.tsx';
import { flush, mount } from './helpers/kit.ts';

function fakeChart() {
  const destroy = vi.fn();
  const setTheme = vi.fn();
  const setMarket = vi.fn(async () => {});
  const setColors = vi.fn();
  const setLayoutMode = vi.fn();
  const retry = vi.fn(async () => {});
  const openSettings = vi.fn();
  const addIndicator = vi.fn();
  const availableIndicators = vi.fn(async (): Promise<readonly NativeIndicatorInfo[]> => [
    { type: 'sma', title: 'Simple Moving Average', supported: true, present: false },
    { type: 'rsi', title: 'Relative Strength Index', supported: false, present: false },
  ]);
  const handle: DetailChartHandle = {
    destroy,
    setTheme,
    setMarket,
    setColors,
    setLayoutMode,
    retry,
    openSettings,
    addIndicator,
    availableIndicators,
  };
  return { handle, destroy, setTheme, setMarket, setColors, setLayoutMode, retry, openSettings, addIndicator, availableIndicators };
}

function readyCreate(handle: DetailChartHandle) {
  return vi.fn((_container: HTMLElement, options: DetailChartOptions) => {
    options.onStatus?.('ready');
    return handle;
  });
}

describe('InstrumentDetailChart', () => {
  test('首次创建前显示加载;就绪后交给 create 一次,并保留同一实例', async () => {
    const made = fakeChart();
    let finish: ((handle: DetailChartHandle) => void) | undefined;
    const createChart = vi.fn((_container: HTMLElement, _options: DetailChartOptions) => new Promise<DetailChartHandle>((resolve) => {
      finish = (handle) => { _options.onStatus?.('ready'); resolve(handle); };
    }));
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" createChart={createChart} />,
    );
    expect(view.query('[data-testid="instrument-detail-chart-loading"]')).not.toBeNull();
    act(() => { finish?.(made.handle); });
    await flush(async () => { await Promise.resolve(); });
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(createChart.mock.calls[0]?.[1]).toMatchObject({ symbol: 'binance:BTCUSDT', timeframe: 'D' });
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-status')).toBe('ready');
    expect(view.query('[data-testid="instrument-detail-chart-loading"]')).toBeNull();
    view.unmount();
    expect(made.destroy).toHaveBeenCalled();
  });

  test('切周期复用同一个图,走 setMarket,不销毁重建', async () => {
    const made = fakeChart();
    const createChart = readyCreate(made.handle);
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    act(() => {
      (view.query('[data-testid="instrument-detail-period-60"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(made.setMarket).toHaveBeenLastCalledWith('binance:BTCUSDT', '60');
    expect(made.destroy).not.toHaveBeenCalled();
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-period')).toBe('60');
    view.unmount();
  });

  test('颜色变化只调 setColors,不重建图', async () => {
    const made = fakeChart();
    const createChart = readyCreate(made.handle);
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" upColor="#f6465d" downColor="#0ecb81" createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    view.rerender(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" upColor="#0ecb81" downColor="#f6465d" createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(made.setColors).toHaveBeenLastCalledWith('#0ecb81', '#f6465d');
    view.unmount();
  });

  test('失败给可重试的说明,重试再创建', async () => {
    const made = fakeChart();
    const createChart = vi.fn()
      .mockImplementationOnce(() => { throw new Error('上游不可用'); })
      .mockImplementationOnce((_container: HTMLElement, options: DetailChartOptions) => {
        options.onStatus?.('ready');
        return made.handle;
      });
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="instrument-detail-chart-error"]')?.textContent).toContain('上游不可用');
    act(() => {
      (view.query('[data-testid="instrument-detail-chart-retry"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(createChart).toHaveBeenCalledTimes(2);
    expect(view.query('[data-testid="instrument-detail-chart-error"]')).toBeNull();
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-status')).toBe('ready');
    view.unmount();
  });

  test('空 bars 给空态,不画假图', async () => {
    const made = fakeChart();
    const createChart = vi.fn((_container: HTMLElement, options: DetailChartOptions) => {
      options.onStatus?.('empty');
      return made.handle;
    });
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" createChart={createChart} />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="instrument-detail-chart-empty"]')?.textContent).toContain('还没有 K 线');
    view.unmount();
  });

  test('周期条右侧:齿轮开 Vela 设置,指标菜单只列支持的指标', async () => {
    const made = fakeChart();
    const createChart = readyCreate(made.handle);
    const view = mount(
      <InstrumentDetailChart symbol="binance:BTCUSDT" locale="zh" createChart={createChart} />,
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
    expect(view.query('[data-testid="instrument-detail-indicator-rsi"]')).toBeNull();

    act(() => {
      (view.query('[data-testid="instrument-detail-indicator-sma"]') as HTMLButtonElement).click();
    });
    expect(made.addIndicator).toHaveBeenCalledWith('sma');
    expect(view.query('[data-testid="instrument-detail-indicator-menu"]')).toBeNull();
    view.unmount();
  });

  test('周期条按 venue 支持的周期过滤（腾讯 A 股没有 4h）', async () => {
    const made = fakeChart();
    const createChart = readyCreate(made.handle);
    const view = mount(
      <InstrumentDetailChart
        symbol="tencent:603986"
        locale="zh"
        supportedTimeframes={['15', '60', 'D', 'W']}
        createChart={createChart}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="instrument-detail-period-240"]')).toBeNull();
    expect(view.query('[data-testid="instrument-detail-period-D"]')).not.toBeNull();
    expect(view.query('[data-testid="instrument-detail-period-W"]')).not.toBeNull();
    view.unmount();
  });

  test('支持的周期表里没有当前档位时回落到 D，并把图切到 D', async () => {
    const made = fakeChart();
    const createChart = readyCreate(made.handle);
    const view = mount(
      <InstrumentDetailChart
        symbol="binance:BTCUSDT"
        locale="zh"
        supportedTimeframes={['60', 'D']}
        createChart={createChart}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    act(() => {
      (view.query('[data-testid="instrument-detail-period-60"]') as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(made.setMarket).toHaveBeenLastCalledWith('binance:BTCUSDT', '60');
    view.rerender(
      <InstrumentDetailChart
        symbol="tencent:603986"
        locale="zh"
        supportedTimeframes={['D', 'W']}
        createChart={createChart}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(made.setMarket).toHaveBeenLastCalledWith('tencent:603986', 'D');
    expect(view.query('[data-testid="instrument-detail-chart"]')?.getAttribute('data-period')).toBe('D');
    view.unmount();
  });

});
