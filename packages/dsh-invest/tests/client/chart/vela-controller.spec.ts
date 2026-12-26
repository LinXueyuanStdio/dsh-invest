/**
 * 真 Vela 控制器的事件桥:指标增删/输入、图表类型。
 *
 * jsdom 里不装 Vela 本体,只把 `VelaWorkspace` 换成可观察的假实现;这里断言的是
 * 「控制器的回调有没有被 Vela 事件驱动」以及原生/脚本指标走不同入口。
 * @module tests/client/chart/vela-controller
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  chart: undefined as unknown,
  created: 0,
  options: undefined as unknown,
  cell: undefined as unknown,
  suspends: 0,
  resumes: 0,
}));

vi.mock('@luxalgo/vela/workspace', () => {
  class Workspace {
    private readonly cellValue: unknown;
    readonly replay: unknown;
    constructor(_element: unknown, opts: { symbol?: string; timeframe?: string }) {
      state.created += 1;
      state.options = opts;
      Object.assign((state.chart as { market: object }).market, { symbol: opts.symbol, timeframe: opts.timeframe });
      this.cellValue = {
        id: 'c1',
        chart: state.chart,
        symbol: opts.symbol,
        timeframe: opts.timeframe,
        setReplayWatermarkVisible: vi.fn(),
        setTimeframe: vi.fn(),
      };
      state.cell = this.cellValue;
      const replayState = {
        active: false, playing: false, cursorTime: null as number | null,
        remaining: 0, nextTime: null as number | null, intervalMs: 1000,
      };
      const listeners = new Set<() => void>();
      const notify = () => { for (const cb of listeners) cb(); };
      this.replay = {
        get state() { return replayState; },
        bounds: { first: 10, last: 20 },
        async start() { replayState.active = true; replayState.cursorTime = 10; notify(); },
        step() { replayState.cursorTime = 11; notify(); },
        play() { replayState.playing = true; notify(); },
        pause() { replayState.playing = false; notify(); },
        stop() { replayState.active = false; notify(); },
        on(_event: string, cb: () => void) {
          listeners.add(cb);
          return () => { listeners.delete(cb); };
        },
      };
    }
    readonly keymap = { register: (): (() => void) => () => {} };
    /** 主题应用按 workspace 状态里的图表列表逐个下发。 */
    getState(): { charts: Array<{ id: string }> } { return { charts: [{ id: 'c1' }] }; }
    cells(): unknown { return [this.cellValue]; }
    on(_event: string, _cb: () => void): () => void { return () => {}; }
    refreshActions(): void { /* 假实现 */ }
    context(): unknown { return { activeCellId: 'c1' }; }
    cell(): unknown { return this.cellValue; }
    suspend(): void { state.suspends += 1; }
    resume(): void { state.resumes += 1; }
    destroy(): void { /* 假实现 */ }
  }
  return { VelaWorkspace: Workspace, registerLayout: vi.fn() };
});
vi.mock('@luxalgo/vela', () => ({
  sharedBarStore: new Map(),
  // 控制器会在存储边界比较主题调色板;这里只需要两个形状正确的对象。
  DARK_THEME: { background: '#151619', textColor: '#b2b5be', gridColor: '#20222c', borderColor: '#2a2b30' },
  LIGHT_THEME: { background: '#ffffff', textColor: '#1e293b', gridColor: '#cccccc', borderColor: '#d4dae3' },
}));
vi.mock('@luxalgo/vela/providers/binance', () => ({ BinanceProvider: class {} }));
vi.mock('@luxalgo/vela/providers/coinbase', () => ({ CoinbaseProvider: class {} }));
vi.mock('@luxalgo/vela/providers/hyperliquid', () => ({ HyperliquidProvider: class {} }));

import { createVelaController } from '../../../src/client/chart/vela-controller.ts';
import { defaultChartTimezone } from '../../../src/client/chart/timezone.ts';
import type { Study } from '../../../src/shared/document.ts';
import { installMuxMarketPort, type MarketPort } from '../../../src/client/mux/port.ts';
import { resetSharedMarketStream } from '../../../src/client/chart/market-stream.ts';
import { registerHostVenue } from '../../../src/client/chart/host-provider.ts';

/** 一条指标句柄。 */
function handle(id: string, source?: string, nativeType?: string) {
  let values: Record<string, unknown> = { length: 20 };
  return {
    id,
    title: id,
    ...(source === undefined ? {} : { source }),
    ...(nativeType === undefined ? {} : { nativeType }),
    visible: true,
    inputs: [],
    props: [],
    inputValues: () => ({ ...values }),
    setInputs(next: Record<string, unknown>) { values = { ...values, ...next }; },
    propValues: () => ({}),
  };
}

function fakeChart(symbol?: { readonly description?: string }) {
  const handles: ReturnType<typeof handle>[] = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const configListeners = new Set<() => void>();
  const addIndicator = vi.fn((source: string, options?: { readonly id?: string }) => {
    const created = handle(options?.id ?? `s${handles.length + 1}`, source);
    handles.push(created);
    for (const cb of listeners.get('indicator:added') ?? []) cb({ id: created.id });
    return created;
  });
  const addNativeIndicator = vi.fn((type: string) => {
    const created = handle(`s${handles.length + 1}`, undefined, type);
    handles.push(created);
    for (const cb of listeners.get('indicator:added') ?? []) cb({ id: created.id });
    return created;
  });
  const symbolInfo = vi.fn(async (ticker: string) => (symbol?.description === undefined
    ? undefined
    : { ticker, description: symbol.description }));
  return {
    chart: {
      market: {},
      addIndicator,
      addNativeIndicator,
      setTheme: vi.fn(),
      indicators: () => [...handles],
      on(event: string, cb: (payload: unknown) => void) {
        const set = listeners.get(event) ?? new Set();
        set.add(cb);
        listeners.set(event, set);
        return () => { set.delete(cb); };
      },
      emit(event: string, payload: unknown) {
        for (const cb of listeners.get(event) ?? []) cb(payload);
      },
      emitConfig() {
        for (const cb of configListeners) cb();
      },
      data: { resolve: (symbol: string) => {
        const [provider = '', ...rest] = symbol.split(':');
        return { provider, ticker: rest.join(':') };
      }, symbolInfo },
      renderer: {
        config: { grid: true } as unknown,
        get() { return undefined; },
        set: vi.fn(),
        getConfig() { return this.config; },
        applyConfig(next: unknown) { this.config = next; return this; },
        onConfigChanged(cb: () => void) {
          configListeners.add(cb);
          return () => { configListeners.delete(cb); };
        },
      },
    },
    addIndicator,
    addNativeIndicator,
  };
}

beforeEach(() => {
  state.created = 0;
  state.options = undefined;
  state.suspends = 0;
  state.resumes = 0;
});

describe('指标与图表类型事件', () => {
  it('脚本/原生指标走不同入口,事件上报完整清单与 priceStyle', async () => {
    const fake = fakeChart();
    state.chart = fake.chart;
    const onStudies = vi.fn();
    const onPriceStyle = vi.fn();
    const onViewport = vi.fn();
    const onConfig = vi.fn();
    const onReplay = vi.fn();
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'BINANCE:BTCUSDT',
      timeframe: '60',
      onStudiesChange: onStudies,
      onPriceStyleChange: onPriceStyle,
      onViewportChange: onViewport,
      onConfigChange: onConfig,
      onReplayChange: (next: unknown) => { onReplay(next); },
      visibleRange: { from: 1, to: 2 },
      config: { grid: false },
    });
    expect(controller.replayState().active).toBe(false);
    controller.mount(document.createElement('div'));
    expect(state.chart).toBeDefined();

    await controller.addStudy({
      id: 's1', language: 'pine', visible: true, title: 'EMA', source: 'plot(close)',
    });
    expect(fake.addIndicator).toHaveBeenCalledWith('plot(close)', { language: 'pine', id: 's1' });
    expect(onStudies).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 's1', source: 'plot(close)', language: 'pine' }),
    ]);

    const native: Study = {
      id: 's2', language: 'native', visible: true, title: 'Volume', nativeType: 'volume',
    };
    await controller.addStudy(native);
    expect(fake.addNativeIndicator).toHaveBeenCalledWith('volume');
    expect(onStudies).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: 's2', nativeType: 'volume', source: '' }),
    ]));

    fake.chart.emit('indicator:inputs', { id: 's1' });
    fake.chart.emit('indicator:visibility', { id: 's1' });
    expect(onStudies).toHaveBeenCalledTimes(4);
    fake.chart.emit('priceStyle:change', { from: 'candles', to: 'line' });
    expect(onPriceStyle).toHaveBeenCalledWith('line', undefined);

    await expect(controller.addStudy({
      id: 'bad', language: 'pine', visible: true, title: 'empty',
    })).rejects.toThrow(/既没有源码也没有原生类型/);
    await controller.replayStart();
    expect(controller.replayBounds()).toEqual({ oldest: 10, newest: 20 });
    expect(controller.replayState().active).toBe(true);
    controller.replayStep();
    expect(controller.replayState().cursorTime).toBe(11);
    controller.replayPlay();
    expect(controller.replayState().playing).toBe(true);
    controller.replayPause();
    expect(controller.replayState().playing).toBe(false);
    controller.replayStop();
    expect(controller.replayState().active).toBe(false);
    controller.setReplayWatermark(false);

    controller.destroy();
    expect(state.created).toBe(1);
  });
});

describe('脚本输入', () => {
  it('addStudy 把 inputs 交给 Vela;setStudyInputs 改同一条 handle', async () => {
    const fake = fakeChart();
    state.chart = fake.chart;
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'BINANCE:BTCUSDT',
      timeframe: '60',
      onStudiesChange: vi.fn(),
      onPriceStyleChange: vi.fn(),
      onViewportChange: vi.fn(),
      visibleRange: { from: 1, to: 2 },
    });
    controller.mount(document.createElement('div'));

    const study = {
      id: 's_in', language: 'pine', visible: true, title: 'MA', source: 'plot(close)', inputs: { length: 50 },
    };
    await controller.addStudy(study);
    expect(fake.addIndicator).toHaveBeenLastCalledWith('plot(close)', {
      language: 'pine', id: 's_in', inputs: { length: 50 },
    });
    await controller.setStudyInputs?.('s_in', { length: 8 });
    expect(fake.chart.indicators().find((one) => one.id === 's_in')?.inputValues()).toEqual({ length: 8 });
    controller.destroy();
  });
});

describe('数据源拒绝周期', () => {
  it('按 Vela 给的最近档位退档并上报，不落到通用空态', () => {
    const fake = fakeChart();
    state.chart = fake.chart;
    const onFallback = vi.fn();
    const onStatus = vi.fn();
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'BINANCE:BTCUSDT',
      timeframe: '1',
      onTimeframeFallback: (info: unknown) => { onFallback(info); },
    });
    controller.mount(document.createElement('div'));
    controller.onStatus(onStatus);

    fake.chart.emit('data:unavailable', {
      symbol: 'BINANCE:BTCUSDT', timeframe: '1', reason: 'timeframe', default: '60',
    });

    expect(onFallback).toHaveBeenCalledWith({
      requested: '1',
      fallback: '60',
      requestedLabel: '1m',
      fallbackLabel: '1h',
    });
    expect((state.cell as { setTimeframe: ReturnType<typeof vi.fn> }).setTimeframe).toHaveBeenCalledWith('60');
    expect(onStatus).not.toHaveBeenCalledWith(expect.objectContaining({ cause: 'timeframe' }));
    controller.destroy();
  });
});

describe('默认时区', () => {
  it('建 workspace 时把运行环境的时区交给 Vela（有持久化状态时它仍优先）', () => {
    state.chart = fakeChart().chart;
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'BINANCE:BTCUSDT',
      timeframe: '60',
    });
    controller.mount(document.createElement('div'));
    expect(state.options).toMatchObject({ timezone: defaultChartTimezone() });
    controller.destroy();
  });
});

describe('顶栏/状态栏显示名', () => {
  it('把 chart.data.symbolInfo 的 description 写进 ticker 节点,title 保留「名字 (代码)」', async () => {
    const fake = fakeChart({ description: '贵州茅台' });
    state.chart = fake.chart;
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'tencent:600519',
      timeframe: '1d',
    });
    const container = document.createElement('div');
    const node = document.createElement('span');
    node.className = 'vela-widget-symbol';
    container.append(node);
    controller.mount(container);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(node.textContent).toBe('贵州茅台');
    expect(node.getAttribute('title')).toBe('贵州茅台 (600519)');
    expect(fake.chart.data.symbolInfo).toHaveBeenCalledWith('tencent:600519');
    controller.destroy();
  });

  it('没有 description 时保留 ticker', async () => {
    const fake = fakeChart();
    state.chart = fake.chart;
    const controller = createVelaController(document.createElement('div'), {
      theme: 'light',
      providers: {},
      engines: {},
      symbol: 'tencent:600519',
      timeframe: '1d',
    });
    const container = document.createElement('div');
    const node = document.createElement('span');
    node.className = 'vela-widget-symbol';
    container.append(node);
    controller.mount(container);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(node.textContent).toBe('600519');
    expect(node.hasAttribute('title')).toBe(false);
    controller.destroy();
  });
});

describe('页面不可见时挂起工作区', () => {
  it('初始隐藏立即挂起,回到可见再恢复;文档失焦时跟着挂起', () => {
    const fake = fakeChart();
    state.chart = fake.chart;
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      const controller = createVelaController(document.createElement('div'), {
        theme: 'light',
        providers: {},
        engines: {},
        symbol: 'BINANCE:BTCUSDT',
        timeframe: '60',
        visibilityRoot: () => document.createElement('div'),
      });
      controller.mount(document.createElement('div'));
      expect(state.suspends).toBe(1);
      expect(state.resumes).toBe(0);

      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(state.suspends).toBe(1);
      expect(state.resumes).toBe(1);

      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(state.suspends).toBe(2);
      expect(state.resumes).toBe(1);
      controller.destroy();
    } finally {
      visibility.mockRestore();
    }
  });
});

describe('买卖价（Vela quote 特征）', () => {
  it('有 bidsAsks 通道的源订阅当前标的,换标的后改订新标的', () => {
    registerHostVenue({
      id: 'quote-test',
      timeframes: ['1'],
      maxLimit: 1,
      caps: { stream: { channels: ['bidsAsks'], unwatch: false } },
    });
    const queries: unknown[] = [];
    let push: ((quote: { bid?: number; ask?: number; timestamp: number }) => void) | undefined;
    const offPort = installMuxMarketPort({
      connected: true,
      onStatus: () => () => {},
      subscribeBidsAsks(query: unknown, onQuote: typeof push) {
        queries.push(query);
        push = onQuote;
        return () => {};
      },
    } as unknown as MarketPort);
    resetSharedMarketStream();
    try {
      const fake = fakeChart();
      state.chart = fake.chart;
      const controller = createVelaController(document.createElement('div'), {
        theme: 'light',
        providers: {},
        engines: {},
        symbol: 'quote-test:BTCUSDT',
        timeframe: '60',
      });
      controller.mount(document.createElement('div'));
      expect(queries).toEqual([{ venue: 'quote-test', ticker: 'BTCUSDT' }]);

      push?.({ bid: 1, ask: 2, timestamp: 1 });
      expect(fake.chart.renderer.set).toHaveBeenCalledWith('quote', { bid: 1, ask: 2 });

      fake.chart.emit('market:changed', { symbol: 'quote-test:ETHUSDT', timeframe: '60' });
      expect(queries.at(-1)).toEqual({ venue: 'quote-test', ticker: 'ETHUSDT' });
      controller.destroy();
    } finally {
      offPort();
      resetSharedMarketStream();
    }
  });
});
