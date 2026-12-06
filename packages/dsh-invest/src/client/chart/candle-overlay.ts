/**
 * 叠加 K 线：在价格轴上叠一条同周期的 K 线，用自己的价格轴。
 *
 * 只允许两条都是**价格 K 线**：预测市场是 0–1 的概率序列，不是 OHLC，写死排除。
 * 面板是唯一的添加入口 —— 候选过滤与添加时的拒绝共用同一条判据。
 *
 * @module dsh-invest/client/chart/candle-overlay
 */

import {
  msg,
  type NativeIndicator,
  type NativeIndicatorContext,
  type NativeIndicatorDescriptor,
  type OHLCV,
} from '@luxalgo/vela/plugin';
import { Eye, EyeOff, X, createElement as lucideElement } from 'lucide';
import { instrumentOfVelaSymbol } from './vela-symbol.ts';
import { hostVenueIsPrediction } from './host-provider.ts';
import { tickerWithoutMarket } from './venue-market.ts';
import { velaSymbolOf } from '../../shared/invest/identity.ts';

/** 原生指标类型，也是 chart.json 里 `natives[].type`。 */
export const CANDLE_OVERLAY_TYPE = 'dsh-invest-candle-overlay';

/** 一条图最多叠几条。每条占一列独立价格轴，再多就把绘制区挤没了。 */
export const MAX_CANDLE_OVERLAYS = 4;

/** 面板里一条候选只需要这几个字段（与标的搜索的 entry 结构兼容）。 */
export interface OverlayCandidate {
  readonly instrumentId: string;
  readonly venue: string;
  readonly market?: string;
  readonly sourceAssetClass?: string;
  readonly ticker: string;
  readonly eventId?: string;
}

/** 叠加面板请求页面的标的搜索；`accept` 收到的候选满足时才会出现在列表里。 */
export interface CandleOverlayPickRequest {
  readonly accept: (candidate: OverlayCandidate) => boolean;
  readonly onPick: (candidate: OverlayCandidate) => void;
}

/** 面板会碰到的指标句柄（Vela `IndicatorHandle` 的窄切片）。 */
export interface CandleOverlayIndicatorLike {
  readonly id: string;
  readonly nativeType?: string;
  readonly visible: boolean;
  inputValues(): Record<string, unknown>;
  remove(): void;
  setVisible(visible: boolean): void;
}

/** 面板会碰到的图表切片。 */
export interface CandleOverlayChart {
  on?(event: string, handler: (payload?: unknown) => void): () => void;
  indicators?(): readonly CandleOverlayIndicatorLike[];
}

/** 面板的上下文（WidgetContext 的窄切片；测试可以给替身）。 */
export interface CandleOverlayPanelContext {
  readonly symbol: string;
  readonly chart?: CandleOverlayChart;
  addNativeIndicator?(type: string, options?: { inputs?: Record<string, unknown> }): void;
  toast?(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export interface CandleOverlayPanelOptions {
  readonly context: CandleOverlayPanelContext;
  readonly body: HTMLElement;
  readonly locale: () => 'zh' | 'en';
  /** 打开标的搜索；返回 false 表示这个部署没有可用的搜索入口。 */
  readonly openPicker: (request: CandleOverlayPickRequest) => boolean;
  /** 补登记某个 venue 的图表 provider（叠加别的源的票时用）。 */
  readonly ensureProvider?: (venue: string) => void;
}

export interface CandleOverlayPanelHandle {
  /** 活动 cell / widget 换了：重新绑定并重画。 */
  onChart(chart?: unknown): void;
  onOpen(): void;
  destroy(): void;
}

/** 预测市场与宏观序列没有 OHLC，不能叠。 */
const NON_CANDLE_ASSET_CLASSES = new Set(['prediction', 'macro']);

/**
 * 一条搜索候选能不能叠。
 * @param candidate - 搜索面板的一行。
 * @returns 是价格 K 线时为 true；预测市场、宏观序列与事件 outcome 一律 false。
 */
export function isPriceCandleCandidate(candidate: OverlayCandidate): boolean {
  if (candidate.eventId !== undefined) return false;
  const assetClass = (candidate.sourceAssetClass ?? '').trim().toLowerCase();
  if (NON_CANDLE_ASSET_CLASSES.has(assetClass)) return false;
  const market = (candidate.market ?? '').trim().toLowerCase();
  return !NON_CANDLE_ASSET_CLASSES.has(market);
}

/**
 * 当前图的标的能不能作为叠加的底图。
 * @param symbol - 图表标的（`venue[:market]:ticker`）。
 * @returns 不是预测市场时为 true。
 */
export function chartIsPriceCandle(symbol: string): boolean {
  return !hostVenueIsPrediction(instrumentOfVelaSymbol(symbol)?.venue ?? '');
}

/** 叠加标的的结构化身份；`market` 只在确实有市场轴时出现。 */
export interface OverlayInstrument {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
}

/**
 * 同一只叠加标的的规范键：`venue[:market]:ticker`。
 *
 * venue 小写、ticker 大写并去掉可能挂在 ticker 前的市场段；`market` 参与键，
 * 所以同一 ticker 的现货与永续是两条叠加。身份由结构字段直接给出，不再从串反解。
 * @param parts - venue + ticker（+ 可选市场）。
 * @returns 可比较的键；venue 或 ticker 为空时为空串。
 */
export function overlayInstrumentKey(parts: OverlayInstrument): string {
  const venue = parts.venue.trim().toLowerCase();
  const ticker = tickerWithoutMarket(parts.ticker.trim()).toUpperCase();
  if (venue === '' || ticker === '') return '';
  const market = (parts.market ?? '').trim().toLowerCase();
  return market === '' ? `${venue}:${ticker}` : `${venue}:${market}:${ticker}`;
}

/** 叠加色板：避开主图的涨跌绿/红，靠色相区分不同标的。 */
const OVERLAY_PALETTE = [
  '#2962ff',
  '#8b5cf6',
  '#f59e0b',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#6366f1',
  '#f97316',
] as const;

/** 稳定哈希：同一只标的在刷新/重开后仍是同一个颜色。 */
function hashOf(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash;
}

/**
 * 一只叠加标的的主色。
 * @param parts - 叠加标的结构化身份。
 * @returns 十六进制颜色。
 */
export function overlayColorOf(parts: OverlayInstrument): string {
  const key = overlayInstrumentKey(parts);
  return OVERLAY_PALETTE[hashOf(key) % OVERLAY_PALETTE.length]!;
}

/** 十六进制颜色 + 透明度 → rgba()。 */
function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match === null) return hex;
  const value = Number.parseInt(match[1]!, 16);
  const red = (value >> 16) & 0xff;
  const green = (value >> 8) & 0xff;
  const blue = value & 0xff;
  return `rgba(${String(red)}, ${String(green)}, ${String(blue)}, ${String(alpha)})`;
}

/**
 * 叠加蜡烛的配色：同一个色相，实体半透明让主图透出来；涨/跌用透明度区分。
 * @param parts - 叠加标的结构化身份。
 * @returns 蜡烛的 up / down 颜色。
 */
export function overlayCandleColors(parts: OverlayInstrument): { readonly up: string; readonly down: string } {
  const base = overlayColorOf(parts);
  return { up: withAlpha(base, 0.62), down: withAlpha(base, 0.3) };
}

/**
 * 把叠加序列对齐到主图的 bar 槽位。
 *
 * 取「时间不晚于槽位的最后一根」：跨市场的日线开盘时刻不同（A 股按北京时间、
 * 美股按美东），严格相等会让跨市场叠加整条消失。
 * @param chartBars - 主图的 bar。
 * @param overlayBars - 叠加标的的 bar（升序）。
 * @returns 与 chartBars 等长；没有对应 bar 的槽位是 null。
 */
export function alignOverlayBars(
  chartBars: readonly Pick<OHLCV, 'time'>[],
  overlayBars: readonly OHLCV[],
): Array<OHLCV | null> {
  const aligned = new Array<OHLCV | null>(chartBars.length).fill(null);
  let cursor = -1;
  for (let index = 0; index < chartBars.length; index += 1) {
    const time = chartBars[index]!.time;
    while (cursor + 1 < overlayBars.length && overlayBars[cursor + 1]!.time <= time) cursor += 1;
    if (cursor >= 0) aligned[index] = overlayBars[cursor]!;
  }
  return aligned;
}

/** 空槽位：`NaN` 在 Vela 里表示这一格不画蜡烛。 */
function emptyBar(time: number): OHLCV {
  return { time, open: Number.NaN, high: Number.NaN, low: Number.NaN, close: Number.NaN };
}

/** 一根 bar 的时间步长；不足两根时按 1 分钟兜底。 */
function barStepMs(bars: readonly OHLCV[]): number {
  if (bars.length >= 2) {
    const step = bars[bars.length - 1]!.time - bars[bars.length - 2]!.time;
    if (step > 0 && Number.isFinite(step)) return step;
  }
  return 60_000;
}

/** 实时 bar 合并进已有序列（Vela 的 live 可能补发已收盘的那根）。 */
function mergeLiveBar(bars: OHLCV[], bar: OHLCV): void {
  const last = bars[bars.length - 1];
  if (last === undefined || bar.time > last.time) bars.push(bar);
  else if (bar.time === last.time) bars[bars.length - 1] = bar;
}

/** 拉到的新页与已有尾巴合并：新页为准，比它新的旧 bar 保留。 */
function mergeFetchedBars(fetched: readonly OHLCV[], existing: readonly OHLCV[]): OHLCV[] {
  if (existing.length === 0) return [...fetched];
  if (fetched.length === 0) return [...existing];
  const merged = [...fetched];
  const tail = merged[merged.length - 1]!.time;
  for (const bar of existing) {
    if (bar.time > tail) merged.push(bar);
    else if (bar.time === tail) merged[merged.length - 1] = bar;
  }
  return merged;
}

/** 叠加指标：按主图的周期取另一只标的的 bar，按时间对齐后 emit 成蜡烛。 */
function createCandleOverlay(): NativeIndicator {
  let ctx: NativeIndicatorContext | undefined;
  /** 结构身份是这里的主人；Vela 串只在取数/订阅那道边界上生成。 */
  let instrument: OverlayInstrument = { venue: '', ticker: '' };
  let symbol = '';
  let suspended = false;
  let overlayBars: OHLCV[] = [];
  let fetchedSymbol = '';
  let fetchedFrom = Number.POSITIVE_INFINITY;
  let inFlightFrom: number | null = null;
  let needsCatchup = false;
  let fetchSeq = 0;
  let unsubscribe: (() => void) | undefined;
  let subscribedSymbol = '';
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryAttempt = 0;

  const clearSubscription = (): void => {
    unsubscribe?.();
    unsubscribe = undefined;
    subscribedSymbol = '';
  };

  const clearRetry = (): void => {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  /** 只读 schema 的结构字段；旧 `{ symbol }` 输入不再被认成标的。 */
  const readInputs = (inputs: Record<string, unknown>): void => {
    const venue = typeof inputs['venue'] === 'string' ? inputs['venue'].trim() : '';
    const ticker = typeof inputs['ticker'] === 'string' ? inputs['ticker'].trim() : '';
    const market = typeof inputs['market'] === 'string' ? inputs['market'].trim() : '';
    instrument = { venue, ticker, ...(market === '' ? {} : { market }) };
    symbol = venue === '' || ticker === '' ? '' : velaSymbolOf({ venue, ticker });
  };

  /**
   * 空结果/取数失败不能当成「这段已经覆盖」：换标的时 provider 可能还没登记，
   * 目录索引也可能没就绪。按退避重试几次，拿到第一段数据后停。
   */
  const scheduleRetry = (target: string): void => {
    if (retryTimer !== undefined || retryAttempt >= 6) return;
    const delay = [800, 1_600, 3_200, 6_000, 10_000, 15_000][retryAttempt] ?? 15_000;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      retryAttempt += 1;
      if (ctx === undefined || suspended || symbol !== target) return;
      sync();
    }, delay);
  };

  const reset = (): void => {
    fetchSeq += 1;
    clearSubscription();
    clearRetry();
    retryAttempt = 0;
    overlayBars = [];
    fetchedSymbol = '';
    fetchedFrom = Number.POSITIVE_INFINITY;
    inFlightFrom = null;
    needsCatchup = false;
  };

  const canonical = (value: string): string => {
    const viaData = ctx?.data.canonicalSymbol?.(value);
    return (viaData ?? value).trim().toUpperCase();
  };

  const isOwnSymbol = (value: string): boolean =>
    ctx !== undefined && canonical(value) === canonical(ctx.symbol);

  const ensureSubscription = (target: string): void => {
    const current = ctx;
    if (current === undefined || !current.live || current.subscribeSeries === undefined || suspended) return;
    if (subscribedSymbol === target && unsubscribe !== undefined) return;
    clearSubscription();
    subscribedSymbol = target;
    unsubscribe = current.subscribeSeries(target, current.timeframe, (bar) => {
      if (ctx === undefined || suspended || current !== ctx || symbol !== target) return;
      mergeLiveBar(overlayBars, bar);
      emit(ctx.bars(), target, overlayBars);
    });
  };

  function emit(chartBars: readonly OHLCV[], target: string, secondary: readonly OHLCV[]): void {
    const current = ctx;
    if (current === undefined) return;
    const aligned = target === '' ? [] : alignOverlayBars(chartBars, secondary);
    if (!aligned.some((bar) => bar !== null)) {
      current.emit({ series: [] });
      return;
    }
    const bars = chartBars.map((bar, index) => {
      const source = aligned[index];
      return source === null || source === undefined
        ? emptyBar(bar.time)
        : { time: bar.time, open: source.open, high: source.high, low: source.low, close: source.close };
    });
    const colors = overlayCandleColors(instrument);
    const label = tickerWithoutMarket(instrument.ticker);
    current.emit({
      title: label,
      paneHint: 'price',
      ownScale: true,
      priceAxisLabel: true,
      series: [{
        id: `${CANDLE_OVERLAY_TYPE}:${target}`,
        title: label,
        paneId: '',
        kind: 'candle',
        bars,
        style: { up: colors.up, down: colors.down },
      }],
    });
  }

  const sync = (): void => {
    const current = ctx;
    if (current === undefined) return;
    const chartBars = current.bars();
    if (symbol === '') {
      reset();
      emit(chartBars, '', []);
      current.setStatus('idle');
      return;
    }
    if (isOwnSymbol(symbol)) {
      reset();
      emit(chartBars, symbol, []);
      current.setStatus('idle');
      return;
    }
    if (fetchedSymbol !== symbol) {
      clearSubscription();
      clearRetry();
      retryAttempt = 0;
      overlayBars = [];
      fetchedSymbol = symbol;
      fetchedFrom = Number.POSITIVE_INFINITY;
      inFlightFrom = null;
      needsCatchup = false;
    }
    emit(chartBars, symbol, overlayBars);
    if (current.fetchSeries === undefined || chartBars.length === 0) {
      current.setStatus('idle');
      return;
    }
    const earliest = chartBars[0]!.time;
    if (!needsCatchup && fetchedFrom < Number.POSITIVE_INFINITY && earliest >= fetchedFrom) {
      ensureSubscription(symbol);
      current.setStatus('idle');
      return;
    }
    if (!needsCatchup && inFlightFrom !== null && earliest >= inFlightFrom) return;
    const seq = ++fetchSeq;
    inFlightFrom = earliest;
    needsCatchup = false;
    current.setStatus('loading');
    const step = barStepMs(chartBars);
    const range = {
      from: earliest,
      to: chartBars[chartBars.length - 1]!.time + step,
      limit: chartBars.length + 64,
    };
    void current.fetchSeries(symbol, current.timeframe, range)
      .then(
        (fetched) => ({ ok: true, fetched }),
        () => ({ ok: false, fetched: [] as OHLCV[] }),
      )
      .then(({ ok, fetched }) => {
        if (seq !== fetchSeq || ctx === undefined || suspended || symbol !== fetchedSymbol) return;
        inFlightFrom = null;
        if (ok && fetched.length > 0) {
          overlayBars = mergeFetchedBars(fetched, overlayBars);
          fetchedFrom = Math.min(fetchedFrom, earliest);
          retryAttempt = 0;
          clearRetry();
          ensureSubscription(symbol);
          emit(ctx.bars(), symbol, overlayBars);
        } else {
          scheduleRetry(symbol);
        }
        ctx.setStatus('idle');
      });
  };

  return {
    start(next, inputs) {
      ctx = next;
      readInputs(inputs);
      suspended = false;
      needsCatchup = false;
      sync();
    },
    onBars() {
      if (ctx === undefined || suspended) return;
      sync();
    },
    onViewport() {
      // 视口变化不单独取数：`onBars` 已经覆盖「历史往前长」的那条路径。
    },
    setInputs(inputs) {
      readInputs(inputs);
      if (ctx === undefined || suspended) return;
      sync();
    },
    suspend() {
      suspended = true;
      fetchSeq += 1;
      inFlightFrom = null;
      needsCatchup = true;
      clearSubscription();
      clearRetry();
    },
    resume() {
      suspended = false;
      if (ctx !== undefined) sync();
    },
    stop() {
      suspended = true;
      fetchSeq += 1;
      clearSubscription();
      clearRetry();
      reset();
      ctx = undefined;
      instrument = { venue: '', ticker: '' };
      symbol = '';
    },
  };
}

export const candleOverlayDescriptor: NativeIndicatorDescriptor = {
  type: CANDLE_OVERLAY_TYPE,
  title: msg('dsh-invest.overlay.candles', 'Overlay candles'),
  paneHint: 'price',
  overlay: true,
  // 图例行由面板取代：同一条叠加在两处各出现一次，删除/隐藏会长出两套入口。
  legend: false,
  multiInstance: true,
  catalog: false,
  /*
   * 身份在创建时一次写全，三个字段在运行期都非空，所以这几行在设置对话框里
   * 不会出现；但字段仍必须声明 —— 没有 schema 的键会被 inputDeltas 丢掉，
   * 叠加就恢复不回来。
   */
  inputsSchema: () => [
    {
      key: 'venue',
      title: 'Venue',
      type: 'string',
      defval: '',
      group: 'Settings',
      when: { key: 'ticker', equals: '' },
    },
    {
      key: 'ticker',
      title: 'Ticker',
      type: 'string',
      defval: '',
      group: 'Settings',
      when: { key: 'venue', equals: '' },
    },
    {
      key: 'market',
      title: 'Market',
      type: 'string',
      defval: '',
      group: 'Settings',
      when: [{ key: 'venue', equals: '' }, { key: 'ticker', equals: '' }],
    },
  ],
  defaultInputs: () => ({ venue: '', ticker: '', market: '' }),
  create: createCandleOverlay,
};

/** 叠加的一行。 */
interface OverlayRow {
  readonly handle: CandleOverlayIndicatorLike;
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
}

/** 一个元素。 */
function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  content?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

/** 一个 Lucide 图标。 */
function lucideIcon(node: unknown): SVGSVGElement {
  const svg = lucideElement(node as Parameters<typeof lucideElement>[0]) as SVGSVGElement;
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  return svg;
}

/**
 * 右侧「叠加」面板：列出现有叠加、添加同周期 K 线、逐条隐藏/移除。
 * @param options - 上下文、容器与搜索入口。
 * @returns 面板句柄。
 */
export function mountCandleOverlayPanel(options: CandleOverlayPanelOptions): CandleOverlayPanelHandle {
  const text = (zh: string, en: string): string => (options.locale() === 'en' ? en : zh);
  const body = options.body;
  body.classList.add('dsh-invest-ext-panel');

  const context = options.context;
  let boundChart: CandleOverlayChart | undefined;
  let destroyed = false;
  const unbinds: Array<() => void> = [];

  const chartOf = (): CandleOverlayChart | undefined => boundChart ?? context.chart;

  const rows = (): OverlayRow[] => {
    const chart = chartOf();
    if (chart?.indicators === undefined) return [];
    const out: OverlayRow[] = [];
    for (const handle of chart.indicators()) {
      if (handle.nativeType !== CANDLE_OVERLAY_TYPE) continue;
      const values = handle.inputValues();
      const venue = String(values['venue'] ?? '').trim();
      const ticker = String(values['ticker'] ?? '').trim();
      if (venue === '' || ticker === '') continue;
      const market = String(values['market'] ?? '').trim();
      out.push({ handle, venue, ticker, ...(market === '' ? {} : { market }) });
    }
    return out;
  };

  const baseOverlayable = (): boolean => chartIsPriceCandle(context.symbol);

  /** 底图的结构身份；认不出 Vela 串时 undefined。 */
  const chartInstrument = (): OverlayInstrument | undefined => instrumentOfVelaSymbol(context.symbol);

  /** 候选是不是当前底图（键同口径）。 */
  const sameAsChart = (parts: OverlayInstrument): boolean => {
    const base = chartInstrument();
    return base !== undefined && overlayInstrumentKey(base) === overlayInstrumentKey(parts);
  };

  /**
   * 图只注册「文档里出现过的标的 + 当前标的」的源。恢复出来的叠加要在面板挂上时补登记，
   * 指标那边的空结果重试会等到 provider 就位。
   */
  const ensureProviders = (): void => {
    for (const row of rows()) {
      if (row.venue !== '') options.ensureProvider?.(row.venue);
    }
  };

  const status = element('p', 'dsh-invest-ext-status');
  const hint = element('p', 'dsh-invest-ext-muted');
  const list = element('div', 'dsh-invest-ext-list');
  const add = element('button', 'dsh-invest-ext-button dsh-invest-ext-button-primary');
  add.type = 'button';
  add.dataset['testid'] = 'candle-overlay-add';
  add.textContent = text('添加 K 线', 'Add candles');
  const actions = element('div', 'dsh-invest-ext-button-row');
  actions.append(add);
  const root = element('section', 'dsh-invest-ext-section');
  root.append(actions, hint, status, list);
  body.replaceChildren(root);

  const fail = (message: string): void => {
    status.dataset['kind'] = 'error';
    status.textContent = message;
  };

  const show = (message: string): void => {
    status.dataset['kind'] = 'success';
    status.textContent = message;
  };

  const addOverlay = (candidate: OverlayCandidate): void => {
    if (!baseOverlayable()) {
      fail(text('当前标的是概率价格，不能叠加 K 线。', 'This symbol is a probability price, not a candle series.'));
      return;
    }
    if (context.addNativeIndicator === undefined) {
      fail(text('当前宿主不支持叠加。', 'This host cannot overlay candles.'));
      return;
    }
    const wanted = overlayInstrumentKey(candidate);
    if (wanted === '' || sameAsChart(candidate)) {
      fail(text('它就是当前标的。', 'That is the current symbol.'));
      return;
    }
    const existing = rows();
    if (existing.some((row) => overlayInstrumentKey(row) === wanted)) {
      fail(text('这条 K 线已经叠加了。', 'That candle is already overlaid.'));
      return;
    }
    if (existing.length >= MAX_CANDLE_OVERLAYS) {
      fail(text(`最多叠加 ${String(MAX_CANDLE_OVERLAYS)} 条 K 线。`, `Up to ${String(MAX_CANDLE_OVERLAYS)} overlaid candles.`));
      return;
    }
    if (candidate.venue !== '') options.ensureProvider?.(candidate.venue);
    const market = candidate.market?.trim();
    context.addNativeIndicator(CANDLE_OVERLAY_TYPE, {
      inputs: {
        venue: candidate.venue,
        ticker: candidate.ticker,
        ...(market === undefined || market === '' ? {} : { market }),
      },
    });
    show(text('已叠加。', 'Overlaid.'));
    render();
  };

  const openPicker = (): void => {
    if (!baseOverlayable()) {
      fail(text('当前标的是概率价格，不能叠加 K 线。', 'This symbol is a probability price, not a candle series.'));
      return;
    }
    const opened = options.openPicker({
      accept(candidate) {
        if (!isPriceCandleCandidate(candidate)) return false;
        const wanted = overlayInstrumentKey(candidate);
        if (wanted === '' || sameAsChart(candidate)) return false;
        return !rows().some((row) => overlayInstrumentKey(row) === wanted);
      },
      onPick(candidate) {
        addOverlay(candidate);
      },
    });
    if (!opened) fail(text('标的选择不可用。', 'Symbol search is unavailable.'));
  };

  const rowAction = (node: unknown, label: string, onClick: () => void): HTMLButtonElement => {
    const button = element('button', 'dsh-invest-ext-icon-button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(lucideIcon(node));
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
    return button;
  };

  /** 面板内容；`render` 在闭包里被 addOverlay 先引用。 */
  function render(): void {
    if (destroyed) return;
    const allowed = baseOverlayable();
    add.disabled = !allowed || context.addNativeIndicator === undefined;
    hint.hidden = allowed;
    hint.textContent = allowed ? '' : text('当前标的是概率价格，不能叠加 K 线。', 'This symbol is a probability price, not a candle series.');
    list.replaceChildren();
    const current = rows();
    if (current.length === 0) {
      list.append(element('div', 'dsh-invest-ext-empty', text('还没有叠加的 K 线。', 'No overlaid candles yet.')));
      return;
    }
    for (const row of current) {
      const line = element('div', 'dsh-invest-ext-list-row dsh-invest-ext-overlay-row');
      line.dataset['testid'] = 'candle-overlay-row';
      line.dataset['symbol'] = `${row.venue}:${row.ticker}`;
      const swatch = element('span', 'dsh-invest-ext-swatch');
      swatch.style.background = overlayColorOf(row);
      const title = element('span', 'dsh-invest-ext-title', tickerWithoutMarket(row.ticker));
      const venue = element('span', 'dsh-invest-ext-caption', row.venue);
      const controls = element('span', 'dsh-invest-ext-row-actions');
      const toggle = rowAction(
        row.handle.visible ? Eye : EyeOff,
        row.handle.visible ? text('隐藏', 'Hide') : text('显示', 'Show'),
        () => {
          row.handle.setVisible(!row.handle.visible);
          render();
        },
      );
      toggle.dataset['testid'] = 'candle-overlay-toggle';
      const remove = rowAction(X, text('移除', 'Remove'), () => {
        row.handle.remove();
        render();
      });
      remove.dataset['testid'] = 'candle-overlay-remove';
      controls.append(toggle, remove);
      line.append(swatch, title, venue, controls);
      list.append(line);
    }
  }

  const bind = (chart: CandleOverlayChart | undefined): void => {
    for (const unbind of unbinds) unbind();
    unbinds.length = 0;
    if (chart?.on === undefined) return;
    for (const event of ['indicator:added', 'indicator:removed', 'market:changed']) {
      unbinds.push(chart.on(event, () => { render(); }));
    }
  };

  add.addEventListener('click', openPicker);
  bind(chartOf());
  render();
  ensureProviders();

  return {
    onChart(chart) {
      boundChart = (chart as CandleOverlayChart | undefined) ?? undefined;
      bind(chartOf());
      render();
      ensureProviders();
    },
    onOpen() {
      render();
      ensureProviders();
    },
    destroy() {
      destroyed = true;
      for (const unbind of unbinds) unbind();
      unbinds.length = 0;
      root.remove();
    },
  };
}
