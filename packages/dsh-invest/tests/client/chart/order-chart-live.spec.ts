/**
 * 下单 dock 迷你图的可见性退订。
 *
 * 右侧面板收起是 `translateX` + `visibility:hidden`，尺寸不变，ResizeObserver
 * 看不出「已经不显示了」；订阅要按元素可见性退掉，隐藏期间不再发 REST/WS。
 *
 * @module tests/client/chart/order-chart-live
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataProvider } from '@luxalgo/vela';

const h = vi.hoisted(() => {
  const state = {
    provider: undefined as unknown,
    opens: 0,
    closes: 0,
    destroyed: false,
    suspends: 0,
    resumes: 0,
  };
  return { state, theme: vi.fn(), add: vi.fn(() => null), marks: vi.fn() };
});

vi.mock('@luxalgo/vela', () => ({
  DARK_THEME: { background: 'dark' }, LIGHT_THEME: { background: 'light' },
  sharedBarStore: { get: () => undefined },
  Vela: class {
    readonly data: {
      registerProvider(venue: string, provider: unknown): void;
      resolve(): null;
    };
    readonly drawings = { add: h.add, remove: () => {}, lock: () => {} };
    readonly marks = { set: h.marks };
    readonly setTheme = h.theme;
    readonly market = { bars: 1_000 };
    constructor(_container: HTMLElement, options: { theme: unknown }) {
      h.theme(options.theme);
      this.data = {
        registerProvider: (_venue, provider) => { h.state.provider = provider; },
        resolve: () => null,
      };
    }
    on(): () => void { return () => {}; }
    async ready(): Promise<void> {}
    async setMarket(): Promise<void> {}
    async historyComplete(): Promise<void> {}
    resize(): void {}
    setLocale(): void {}
    suspend(): void { h.state.suspends += 1; }
    resume(): void { h.state.resumes += 1; }
    destroy(): void { h.state.destroyed = true; }
  },
}));

vi.mock('../../../src/client/chart/vela-controller.ts', () => ({
  hostProviderFor: () => ({ noteSymbolFacts: () => {}, noteInstrument: () => {} }),
  createVelaProviders: () => ({
    binance: () => ({
      subscribe(_ticker: string, _timeframe: string, onBar: (bar: never) => void) {
        h.state.opens += 1;
        return () => { h.state.closes += 1; };
      },
      getBars: async () => [],
    } as unknown as DataProvider),
  }),
}));

vi.mock('../../../src/client/chart/vela-locale.ts', () => ({
  ensureVelaLocales: () => {},
  velaLocaleOf: () => 'en',
}));

import { applyColorScheme, clearColorScheme, upDownColorsOf } from '../../../src/client/color-scheme.ts';
import { mountOrderChart } from '../../../src/client/chart/order-chart.ts';
import type { OrderChartDescribe } from '../../../src/client/chart/order-chart.ts';

/** 同步可触发的 IntersectionObserver：默认报告不可见。 */
class FakeIntersectionObserver {
  static readonly all: FakeIntersectionObserver[] = [];
  readonly root = null;
  readonly rootMargin = '0px';
  readonly thresholds = [0];
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.all.push(this);
  }

  observe(): void { this.set(false); }
  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] { return []; }

  set(intersecting: boolean): void {
    this.callback([{ isIntersecting: intersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

const describeText: OrderChartDescribe = {
  orderLine: () => '',
  entryLine: () => '',
  breakevenLine: () => '',
  fillArrow: () => '',
  fillTooltip: () => '',
  fillsGroup: '',
};

describe('下单 dock 迷你图的订阅', () => {
  beforeEach(() => {
    h.state.provider = undefined;
    h.state.opens = 0;
    h.state.closes = 0;
    h.state.destroyed = false;
    h.state.suspends = 0;
    h.state.resumes = 0;
    FakeIntersectionObserver.all.length = 0;
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  });

  afterEach(() => {
    clearColorScheme();
    vi.unstubAllGlobals();
  });

  it('同一张图的蜡烛、挂单线、成交箭头和标记一起换色，销毁后停止更新', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    applyColorScheme('cn');
    const handle = await mountOrderChart({
      container, symbol: 'binance:BTCUSDT', venue: 'binance', timeframe: '60', locale: 'zh', theme: 'dark',
      annotations: {
        lines: [{ kind: 'order', id: 'limit', side: 'sell', price: 102 }],
        fills: [{ id: 'trade', time: 1, side: 'buy', qty: '1', price: 100 }],
        signature: 'sample',
      },
      describe: describeText, onStatus: () => {},
    });
    try {
      for (const scheme of ['cn', 'intl'] as const) {
        applyColorScheme(scheme);
        const { up, down } = upDownColorsOf(scheme);
        expect(h.theme).toHaveBeenLastCalledWith(expect.objectContaining({ background: 'dark', upColor: up, downColor: down }));
        expect(h.add.mock.calls.slice(-2)).toMatchObject([
          ['hline', { style: { lineColor: down } }],
          ['arrowmarkup', { style: { lineColor: up }, text: { color: up } }],
        ]);
        expect(h.marks.mock.calls.at(-1)?.[0]).toMatchObject([{ glyph: { letter: 'B', color: up } }]);
      }
    } finally {
      handle.destroy();
      container.remove();
    }
    const count = h.theme.mock.calls.length;
    applyColorScheme('cn');
    expect(h.theme.mock.calls).toHaveLength(count);
  });

  it('面板不显示时不订阅，隐藏时退订，恢复后重订', async () => {
    const container = document.createElement('div');
    document.body.append(container);

    const handle = await mountOrderChart({
      container,
      symbol: 'binance:NVDA/USDT:USDT',
      venue: 'binance',
      timeframe: '60',
      locale: 'zh',
      theme: 'dark',
      annotations: { lines: [], fills: [], signature: '' },
      describe: describeText,
      onStatus: () => {},
    });

    const provider = h.state.provider as DataProvider;
    expect(provider).toBeDefined();
    expect(h.state.suspends).toBe(1);
    const stop = provider.subscribe!('NVDA/USDT:USDT', '60', () => {});
    expect(h.state.opens).toBe(0);

    const observer = FakeIntersectionObserver.all.at(-1)!;
    observer.set(true);
    expect(h.state.opens).toBe(1);
    expect(h.state.resumes).toBe(1);

    observer.set(false);
    expect(h.state.closes).toBe(1);
    expect(h.state.opens).toBe(1);
    expect(h.state.suspends).toBe(2);

    observer.set(true);
    expect(h.state.opens).toBe(2);
    expect(h.state.resumes).toBe(2);

    stop();
    expect(h.state.closes).toBe(2);
    handle.destroy();
    expect(h.state.destroyed).toBe(true);
    container.remove();
  });
});
