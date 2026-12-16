/**
 * hover K 线的订阅生命周期：图 ready 后才订阅实时 bar；页面不可见退订，
 * 恢复可见重订；卸载时退订并销毁图。
 * @module tests/client/quote-hover-chart
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { QuoteHoverChart } from '../../src/client/components/quote-hover-chart.tsx';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const vela = vi.hoisted(() => {
  class FakeChart {
    static instances: FakeChart[] = [];
    readonly renderer = { applyConfig: vi.fn(), set: vi.fn() };
    readonly setMarket = vi.fn(async () => undefined);
    readonly setVisibleRangePreset = vi.fn();
    readonly destroy = vi.fn();
    constructor(
      readonly container: HTMLElement,
      readonly options: unknown,
    ) {
      FakeChart.instances.push(this);
    }
    async ready(): Promise<void> {}
  }
  return { FakeChart };
});

vi.mock('@luxalgo/vela', () => ({ Vela: vela.FakeChart }));
vi.mock('../../src/client/chart/vela-locale.ts', () => ({
  ensureVelaLocales: vi.fn(),
  velaLocaleOf: (locale: string) => locale,
}));

const data = vi.hoisted(() => ({
  loadQuoteChartData: vi.fn(),
  preloadQuoteHoverChart: vi.fn(),
}));
vi.mock('../../src/client/quote-chart-data.ts', () => data);

const stream = vi.hoisted(() => {
  const subscriptions: Array<{ readonly stop: ReturnType<typeof vi.fn> }> = [];
  const subscribe = vi.fn(() => {
    const entry = { stop: vi.fn() };
    subscriptions.push(entry);
    return entry.stop;
  });
  return {
    subscriptions,
    subscribe,
    sharedMarketStream: () => ({ subscribe }),
  };
});
vi.mock('../../src/client/chart/market-stream.ts', () => ({
  sharedMarketStream: stream.sharedMarketStream,
}));

const BARS: OHLCV[] = [
  { time: 60_000, open: 10, high: 11, low: 9, close: 10.5, volume: 1 },
  { time: 120_000, open: 10.5, high: 12, low: 10, close: 11.5, volume: 2 },
];

const PLAN = {
  mode: 'window',
  timeframe: '1',
  priceStyle: 'candles',
  from: 0,
  to: 121_000,
  limit: 2,
} as const;

function target() {
  return { venue: 'binance', ticker: 'BTC/USDT', market: 'spot', family: 'spot' } as const;
}

async function waitReady(mounted: Mounted): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    if (mounted.query('[data-testid="quote-hover-chart"]')?.getAttribute('data-status') === 'ready') return;
  }
}

beforeEach(() => {
  data.loadQuoteChartData.mockReset();
  data.loadQuoteChartData.mockResolvedValue({
    plan: PLAN,
    bars: BARS,
    identity: { family: 'spot' },
  });
  data.preloadQuoteHoverChart.mockReset();
  stream.subscriptions.length = 0;
  stream.subscribe.mockClear();
  vela.FakeChart.instances.length = 0;
});

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('QuoteHoverChart', () => {
  it('ready 后订阅实时 bar；隐藏退订；恢复可见重订；卸载销毁图', async () => {
    const mounted = mount(createElement(QuoteHoverChart, {
      target: target(),
      locale: 'en',
      labels: { loading: 'loading', empty: 'empty', error: 'error' },
      previousClose: 10,
    }));
    await waitReady(mounted);
    expect(vela.FakeChart.instances).toHaveLength(1);
    expect(stream.subscribe).toHaveBeenCalledTimes(1);
    const firstStop = stream.subscriptions[0]!.stop;

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(firstStop).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(stream.subscribe).toHaveBeenCalledTimes(2);
    const secondStop = stream.subscriptions[1]!.stop;

    mounted.unmount();
    expect(secondStop).toHaveBeenCalledTimes(1);
    expect(vela.FakeChart.instances[0]!.destroy).toHaveBeenCalledTimes(1);
  });
});
