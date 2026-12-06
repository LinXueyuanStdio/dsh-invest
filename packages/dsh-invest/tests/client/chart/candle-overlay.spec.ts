import { describe, expect, it, vi } from 'vitest';
import {
  CANDLE_OVERLAY_TYPE,
  alignOverlayBars,
  candleOverlayDescriptor,
  chartIsPriceCandle,
  isPriceCandleCandidate,
  mountCandleOverlayPanel,
  overlayCandleColors,
  overlayColorOf,
  overlayInstrumentKey,
  type CandleOverlayIndicatorLike,
  type CandleOverlayPickRequest,
} from '../../../src/client/chart/candle-overlay.ts';
import { registerHostVenue } from '../../../src/client/chart/host-provider.ts';

const BAR = (time: number, close: number) => ({ time, open: close, high: close, low: close, close });

describe('叠加 K 线的兼容判据', () => {
  it('预测市场/宏观/事件 outcome 不是价格 K 线', () => {
    expect(isPriceCandleCandidate({ instrumentId: 'polymarket:1', venue: 'polymarket', sourceAssetClass: 'prediction', ticker: '1' })).toBe(false);
    expect(isPriceCandleCandidate({ instrumentId: 'x:1', venue: 'x', market: 'prediction', ticker: '1' })).toBe(false);
    expect(isPriceCandleCandidate({ instrumentId: 'x:1', venue: 'x', sourceAssetClass: 'macro', ticker: '1' })).toBe(false);
    expect(isPriceCandleCandidate({ instrumentId: 'x:1', venue: 'x', ticker: '1', eventId: 'e' })).toBe(false);
  });

  it('股票/ETF/加密/外汇与未知来源都算价格 K 线', () => {
    expect(isPriceCandleCandidate({ instrumentId: 'tencent:600519', venue: 'tencent', sourceAssetClass: 'equity', ticker: '600519' })).toBe(true);
    expect(isPriceCandleCandidate({ instrumentId: 'eastmoney:510300', venue: 'eastmoney', sourceAssetClass: 'etf', ticker: '510300' })).toBe(true);
    expect(isPriceCandleCandidate({ instrumentId: 'binance:BTCUSDT', venue: 'binance', sourceAssetClass: 'crypto', ticker: 'BTCUSDT' })).toBe(true);
    expect(isPriceCandleCandidate({ instrumentId: 'ecb:EURUSD', venue: 'ecb', sourceAssetClass: 'fx', ticker: 'EURUSD' })).toBe(true);
    expect(isPriceCandleCandidate({ instrumentId: 'custom:ABC', venue: 'custom', ticker: 'ABC' })).toBe(true);
  });

  it('规范键直接由结构字段生成：venue 小写、ticker 大写', () => {
    expect(overlayInstrumentKey({ venue: 'Tencent', ticker: '600519' })).toBe('tencent:600519');
    expect(overlayInstrumentKey({ venue: ' tencent ', ticker: '510300', market: 'stock' })).toBe('tencent:stock:510300');
    expect(overlayInstrumentKey({ venue: 'BINANCE', ticker: 'BTC/USDT', market: 'spot' })).toBe('binance:spot:BTC/USDT');
    expect(overlayInstrumentKey({ venue: 'ccxt.binance', ticker: 'BTC/USDT:USDT' })).toBe('ccxt.binance:BTC/USDT:USDT');
    expect(overlayInstrumentKey({ venue: '', ticker: '600519' })).toBe('');
    expect(overlayInstrumentKey({ venue: 'tencent', ticker: '   ' })).toBe('');
  });

  it('同 ticker 不同 market 是不同键', () => {
    expect(overlayInstrumentKey({ venue: 'binance', ticker: 'BTCUSDT', market: 'spot' }))
      .not.toBe(overlayInstrumentKey({ venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' }));
    expect(overlayInstrumentKey({ venue: 'binance', ticker: 'BTCUSDT', market: 'spot' }))
      .not.toBe(overlayInstrumentKey({ venue: 'binance', ticker: 'BTCUSDT' }));
  });

  it('底图是预测市场时不能叠', () => {
    registerHostVenue({ id: 'polymarket', timeframes: [], maxLimit: 0, markets: ['prediction'] });
    expect(chartIsPriceCandle('polymarket:561974')).toBe(false);
    expect(chartIsPriceCandle('tencent:600519')).toBe(true);
    expect(chartIsPriceCandle('custom:ABC')).toBe(true);
  });
});

describe('叠加序列对齐与配色', () => {
  it('取不晚于槽位的最后一根，槽位等长', () => {
    const aligned = alignOverlayBars(
      [{ time: 10 }, { time: 20 }, { time: 30 }],
      [BAR(5, 1), BAR(20, 2)],
    );
    expect(aligned.map((bar) => bar?.close ?? null)).toEqual([1, 2, 2]);
    expect(alignOverlayBars([{ time: 10 }], []).every((bar) => bar === null)).toBe(true);
    expect(alignOverlayBars([{ time: 1 }], [BAR(5, 1)])[0]).toBeNull();
  });

  it('同一只标的每次拿到同一个颜色', () => {
    expect(overlayColorOf({ venue: 'tencent', ticker: '600519' }))
      .toBe(overlayColorOf({ venue: 'TENCENT', ticker: '600519' }));
    expect(overlayColorOf({ venue: 'tencent', ticker: '600519' })).toMatch(/^#[0-9a-f]{6}$/i);
    expect(overlayCandleColors({ venue: 'tencent', ticker: '600519' }).up)
      .not.toBe(overlayCandleColors({ venue: 'tencent', ticker: '600519' }).down);
  });
});

describe('candleOverlayDescriptor', () => {
  it('是隐藏图例、可多实例、不进指标目录的叠加指标', () => {
    expect(candleOverlayDescriptor.type).toBe(CANDLE_OVERLAY_TYPE);
    expect(candleOverlayDescriptor.overlay).toBe(true);
    expect(candleOverlayDescriptor.paneHint).toBe('price');
    expect(candleOverlayDescriptor.legend).toBe(false);
    expect(candleOverlayDescriptor.multiInstance).toBe(true);
    expect(candleOverlayDescriptor.catalog).toBe(false);
    expect(candleOverlayDescriptor.inputsSchema().map((input) => input.key)).toEqual(['venue', 'ticker', 'market']);
    expect(candleOverlayDescriptor.defaultInputs()).toEqual({ venue: '', ticker: '', market: '' });
  });

  it('把另一只标的的 bar 对齐成蜡烛，并用自己的价格轴', async () => {
    const emit = vi.fn();
    const setStatus = vi.fn();
    const subscribe = vi.fn(() => () => {});
    const instance = candleOverlayDescriptor.create();
    instance.start({
      id: 'i1',
      symbol: 'tencent:600519',
      timeframe: '1d',
      live: true,
      bars: () => [BAR(10, 100), BAR(20, 101)],
      data: { canonicalSymbol: (value: string) => value },
      emit,
      setStatus,
      pushData: vi.fn(),
      fetchSeries: async () => [BAR(10, 3.5), BAR(20, 3.6)],
      subscribeSeries: subscribe,
    } as never, { venue: 'eastmoney', ticker: '510300' });
    await Promise.resolve();
    await Promise.resolve();
    const output = emit.mock.calls.at(-1)?.[0] as {
      ownScale?: boolean;
      priceAxisLabel?: boolean;
      series: Array<{ kind: string; bars: Array<{ close: number }>; style: { up: string } }>;
    };
    expect(output.ownScale).toBe(true);
    expect(output.priceAxisLabel).toBe(true);
    expect(output.series[0]?.kind).toBe('candle');
    expect(output.series[0]?.bars.map((bar) => bar.close)).toEqual([3.5, 3.6]);
    expect(subscribe).toHaveBeenCalledWith('eastmoney:510300', '1d', expect.any(Function));
    expect(setStatus).toHaveBeenCalledWith('idle');
    instance.stop();
  });

  it('market 留在结构身份里，Vela 边界只拿 venue:ticker', async () => {
    const subscribe = vi.fn(() => () => {});
    const instance = candleOverlayDescriptor.create();
    instance.start({
      id: 'i1',
      symbol: 'binance:ETHUSDT',
      timeframe: '1h',
      live: true,
      bars: () => [BAR(10, 100), BAR(20, 101)],
      data: { canonicalSymbol: (value: string) => value },
      emit: vi.fn(),
      setStatus: vi.fn(),
      pushData: vi.fn(),
      fetchSeries: async () => [BAR(10, 3.5)],
      subscribeSeries: subscribe,
    } as never, { venue: 'binance', ticker: 'BTCUSDT', market: 'spot' });
    await Promise.resolve();
    await Promise.resolve();
    expect(subscribe).toHaveBeenCalledWith('binance:BTCUSDT', '1h', expect.any(Function));
    instance.stop();
  });

  it('叠加当前标的自身时不画第二份', async () => {
    const emit = vi.fn();
    const instance = candleOverlayDescriptor.create();
    instance.start({
      id: 'i1',
      symbol: 'tencent:stock:600519',
      timeframe: '1d',
      live: false,
      bars: () => [BAR(10, 100)],
      data: { canonicalSymbol: (value: string) => value.replace(':stock', '') },
      emit,
      setStatus: vi.fn(),
      pushData: vi.fn(),
    } as never, { venue: 'tencent', ticker: '600519', market: 'stock' });
    expect(emit.mock.calls.at(-1)?.[0]).toEqual({ series: [] });
    instance.stop();
  });

  it('旧 { symbol } 输入不再被识别成标的', () => {
    const emit = vi.fn();
    const setStatus = vi.fn();
    const fetchSeries = vi.fn(async () => [BAR(10, 3.5)]);
    const instance = candleOverlayDescriptor.create();
    instance.start({
      id: 'i1',
      symbol: 'tencent:600519',
      timeframe: '1d',
      live: true,
      bars: () => [BAR(10, 100)],
      data: { canonicalSymbol: (value: string) => value },
      emit,
      setStatus,
      pushData: vi.fn(),
      fetchSeries,
    } as never, { symbol: 'eastmoney:510300' });
    expect(emit).toHaveBeenCalledWith({ series: [] });
    expect(setStatus).toHaveBeenCalledWith('idle');
    expect(fetchSeries).not.toHaveBeenCalled();
    instance.stop();
  });
});

describe('叠加面板', () => {
  interface OverlaySeed {
    readonly venue: string;
    readonly ticker: string;
    readonly market?: string;
  }

  function makePanel(options: {
    symbol?: string;
    seeded?: readonly OverlaySeed[];
    legacy?: readonly string[];
  } = {}) {
    const handles: CandleOverlayIndicatorLike[] = [
      ...(options.seeded ?? []).map((seed, index) => ({
        id: `seed${String(index)}`,
        nativeType: CANDLE_OVERLAY_TYPE,
        visible: true,
        inputValues: () => ({ ...seed }),
        remove: () => {},
        setVisible: () => {},
      })),
      ...(options.legacy ?? []).map((symbol, index) => ({
        id: `legacy${String(index)}`,
        nativeType: CANDLE_OVERLAY_TYPE,
        visible: true,
        inputValues: () => ({ symbol }),
        remove: () => {},
        setVisible: () => {},
      })),
    ];
    const removed = vi.fn();
    const setVisible = vi.fn();
    const ensured: string[] = [];
    const chart = {
      indicators: () => handles,
      on: () => () => {},
    };
    const addNativeIndicator = vi.fn((type: string, addOptions?: { inputs?: Record<string, unknown> }) => {
      const inputs = addOptions?.inputs ?? {};
      const handle: CandleOverlayIndicatorLike = {
        id: `h${String(handles.length)}`,
        nativeType: type,
        visible: true,
        inputValues: () => ({ ...inputs }),
        remove: () => {
          removed();
          handles.splice(handles.indexOf(handle), 1);
        },
        setVisible,
      };
      handles.push(handle);
    });
    const body = document.createElement('div');
    let request: CandleOverlayPickRequest | undefined;
    const panel = mountCandleOverlayPanel({
      context: {
        symbol: options.symbol ?? 'tencent:stock:600519',
        chart,
        addNativeIndicator,
      },
      body,
      locale: () => 'zh',
      openPicker: (next) => { request = next; return true; },
      ensureProvider: (venue) => { ensured.push(venue); },
    });
    return { body, panel, handles, addNativeIndicator, removed, setVisible, ensured, picker: () => request };
  }

  it('添加一条后列出一行，移除会调用 handle.remove', () => {
    const view = makePanel();
    (view.body.querySelector('[data-testid="candle-overlay-add"]') as HTMLButtonElement).click();
    expect(view.picker()).toBeDefined();
    view.picker()!.onPick({ instrumentId: 'sse:510500', venue: 'sse', ticker: '510500' });
    expect(view.addNativeIndicator).toHaveBeenCalledWith(CANDLE_OVERLAY_TYPE, {
      inputs: { venue: 'sse', ticker: '510500' },
    });
    expect(view.ensured).toContain('sse');
    expect(view.body.querySelectorAll('[data-testid="candle-overlay-row"]')).toHaveLength(1);
    (view.body.querySelector('[data-testid="candle-overlay-remove"]') as HTMLButtonElement).click();
    expect(view.removed).toHaveBeenCalledTimes(1);
    expect(view.body.querySelectorAll('[data-testid="candle-overlay-row"]')).toHaveLength(0);
    view.panel.destroy();
  });

  it('同 ticker 不同 market 是两条叠加', () => {
    const view = makePanel();
    const add = view.body.querySelector('[data-testid="candle-overlay-add"]') as HTMLButtonElement;
    add.click();
    view.picker()!.onPick({ instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'spot' });
    add.click();
    view.picker()!.onPick({ instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' });
    expect(view.addNativeIndicator).toHaveBeenNthCalledWith(1, CANDLE_OVERLAY_TYPE, {
      inputs: { venue: 'binance', ticker: 'BTCUSDT', market: 'spot' },
    });
    expect(view.addNativeIndicator).toHaveBeenNthCalledWith(2, CANDLE_OVERLAY_TYPE, {
      inputs: { venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' },
    });
    expect(view.body.querySelectorAll('[data-testid="candle-overlay-row"]')).toHaveLength(2);
    view.panel.destroy();
  });

  it('候选过滤排除预测市场、当前标的与已叠加的标的', () => {
    const view = makePanel();
    (view.body.querySelector('[data-testid="candle-overlay-add"]') as HTMLButtonElement).click();
    const accept = view.picker()!.accept;
    expect(accept({ instrumentId: 'polymarket:1', venue: 'polymarket', sourceAssetClass: 'prediction', ticker: '1' })).toBe(false);
    expect(accept({ instrumentId: 'tencent:stock:600519', venue: 'tencent', ticker: '600519', market: 'stock' })).toBe(false);
    expect(accept({ instrumentId: 'eastmoney:510300', venue: 'eastmoney', sourceAssetClass: 'etf', ticker: '510300' })).toBe(true);
    view.panel.destroy();
  });

  it('恢复出来的叠加在挂载时就补登记 provider', () => {
    const view = makePanel({ seeded: [{ venue: 'sse', ticker: '510300', market: 'etf' }] });
    expect(view.ensured).toContain('sse');
    expect(view.body.querySelectorAll('[data-testid="candle-overlay-row"]')).toHaveLength(1);
    expect(view.body.querySelector('[data-testid="candle-overlay-row"]')?.getAttribute('data-symbol')).toBe('sse:510300');
    view.panel.destroy();
  });

  it('旧 { symbol } 的叠加不再出现在面板里', () => {
    const view = makePanel({ legacy: ['sse:510300'] });
    expect(view.body.querySelectorAll('[data-testid="candle-overlay-row"]')).toHaveLength(0);
    view.panel.destroy();
  });

  it('底图是预测市场时添加按钮禁用', () => {
    registerHostVenue({ id: 'polymarket', timeframes: [], maxLimit: 0, markets: ['prediction'] });
    const view = makePanel({ symbol: 'polymarket:561974' });
    const add = view.body.querySelector('[data-testid="candle-overlay-add"]') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(view.body.textContent).toContain('概率价格');
    view.panel.destroy();
  });
});
