/** 主图和详情图共用的分时切换。每个 cell 独立持有取景、昨收请求和交互锁。 */
import type { ChartCell, VelaWorkspace } from '@luxalgo/vela/workspace';
import type { IntradayPrevious } from '../../shared/document.ts';
import {
  INTRADAY_5D_PRICE_STYLE, INTRADAY_5D_SESSIONS, intraday5DayTimeframeOf,
  intraday5DayWindow, isIntradayPriceStyle, type IntradaySubject,
} from '../../shared/invest/intraday.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import { sessionAt } from '../../shared/venue-session.ts';
import { intradayPreviousOf, rememberIntradayPrevious, setIntradaySupport } from './intraday-entry.ts';
import { intradayPriceAxisTicks } from './intraday-vela.ts';
import { readPreviousCloseOf } from './previous-close.ts';
import { venueInfoOf } from './venue-timeframes.ts';

interface IntradayOptions {
  subject(cell: ChartCell): IntradaySubject | undefined;
  readonly previous?: IntradayPrevious;
  onStyle?(style: string, previous?: IntradayPrevious): void;
}

/** 状态行只在分时里临时隐藏，避免从 priceStyle:change 回放旧 workspace 快照。 */
function lockPlot({ host, chart }: ChartCell): () => void {
  const renderer = chart.renderer;
  const features = ['axisDrag', 'keyboard', 'crosshairOverride', 'priceAxisTicks', 'autoScale'] as const;
  const saved = features.map((name) => [name, renderer.get(name)] as const);
  host.dataset['dshIntraday'] = '1';
  renderer.set({ axisDrag: false, keyboard: false, crosshairOverride: { horizontal: false }, autoScale: true });
  const stop = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const types = ['pointerdown', 'wheel', 'touchstart', 'touchmove', 'dblclick'] as const;
  const targets = new Set(Array.from(host.querySelectorAll('canvas'), (canvas) => canvas.parentElement!));
  for (const target of targets) {
    for (const type of types) target.addEventListener(type, stop, { capture: true, passive: false });
  }
  return () => {
    delete host.dataset['dshIntraday'];
    for (const target of targets) {
      for (const type of types) target.removeEventListener(type, stop, true);
    }
    for (const [name, value] of saved) renderer.set(name, value);
  };
}

interface SessionInfo {
  subject: IntradaySubject;
  clock: VenueClock;
  timeframes: readonly string[];
}

function bindCell(workspace: VelaWorkspace, cell: ChartCell, options: IntradayOptions) {
  const chart = cell.chart;
  let symbol = cell.symbol;
  // undefined 表示仍在查询，null 表示该市场没有分时。
  let info: SessionInfo | null | undefined;
  let styleVersion = 0;
  let entryTimeframe = chart.market.timeframe;
  let restoring = intradayPreviousOf(chart) !== undefined && !isIntradayPriceStyle(cell.priceStyle);
  let disposed = false;
  let metadataVersion = 0;
  let pending: AbortController | undefined;
  let unlock: (() => void) | undefined;
  let expected: string | undefined;

  function isActive(): boolean {
    // 重建网格期间可能短暂没有 active cell，此时 workspace.active 会抛错。
    return (workspace.context().activeCellId ?? workspace.active.id) === cell.id;
  }

  function refresh(): void {
    if (disposed || !isActive()) return;
    setIntradaySupport(workspace.context().host, info != null);
    workspace.refreshActions();
  }

  function cancel(): void {
    pending?.abort();
    pending = undefined;
    expected = undefined;
  }

  function leave(): void {
    cancel();
    unlock?.();
    unlock = undefined;
  }

  function enter(style: string, session: SessionInfo): void {
    cancel();
    const { subject, clock, timeframes } = session;
    const five = style === INTRADAY_5D_PRICE_STYLE;
    const timeframe = five ? intraday5DayTimeframeOf(timeframes) : '1';
    // 元数据或画法事件的微任务晚到时，用户可能已经另选了周期。
    if (chart.market.timeframe !== entryTimeframe && chart.market.timeframe !== timeframe) {
      cell.setPriceStyle(intradayPreviousOf(chart)?.priceStyle ?? 'candles');
      return;
    }
    const now = Date.now();
    const window = intraday5DayWindow(clock, now, five ? INTRADAY_5D_SESSIONS : 1, timeframe);
    if (window === undefined) {
      cell.setPriceStyle(intradayPreviousOf(chart)?.priceStyle ?? 'candles');
      return;
    }
    pending = new AbortController();
    const { signal } = pending;
    const current = (): boolean => !signal.aborted && cell.priceStyle === style
      && chart.market.symbol === symbol && chart.market.timeframe === timeframe;
    expected = timeframe;
    unlock ??= lockPlot(cell);
    chart.renderer.set('priceAxisTicks', null);
    // 先同步 cell 的周期。只调用 chart.setMarket 时，切回旧周期会被 cell 当成无变化。
    cell.setTimeframe(timeframe);
    void readPreviousCloseOf(subject.venue, subject.ticker, clock, {
      ...(subject.market === undefined ? {} : { market: subject.market }),
      ...(subject.type === undefined ? {} : { type: subject.type }),
      now, signal,
    }).then((close) => {
      if (current() && close !== undefined) chart.renderer.set('priceAxisTicks', intradayPriceAxisTicks(close));
    }).catch(() => { /* 取消或无昨收时保留原生刻度。 */ });

    // historyComplete 属于当前请求，被抢占也会 resolve。每次 await 后都核对本次进入。
    void (async () => {
      await chart.historyComplete();
      // 连续切周期时 Vela 只给第一笔发 load:start，后续请求会直接结清上一笔 history。
      if (!signal.aborted) checkMarket();
      if (!current()) return;
      if ((chart.market.bars ?? 500) < window.bars) {
        await chart.setMarket({ bars: window.bars });
        if (!current()) return;
        await chart.historyComplete();
        if (!current()) return;
      }
      chart.setVisibleRange({ from: window.from, to: window.to });
    })().catch(() => { /* 历史加载失败由图表报告。 */ });
  }

  function loadInfo(): void {
    const version = ++metadataVersion;
    const subject = options.subject(cell);
    entryTimeframe = chart.market.timeframe;
    info = undefined;
    leave();
    if (isActive()) setIntradaySupport(workspace.context().host, false);
    const lookup = subject === undefined ? Promise.resolve(undefined)
      : venueInfoOf(subject.venue, chart.i18n?.locale.startsWith('zh') ? 'zh' : 'en').catch(() => undefined);
    void lookup.then((venue) => {
      if (disposed || version !== metadataVersion || chart.market.symbol !== symbol) return;
      info = null;
      if (subject !== undefined && venue?.clock !== undefined && venue.timeframes.includes('1')
        && sessionAt(venue.clock, Date.now()) !== undefined) {
        info = { subject, clock: venue.clock, timeframes: venue.timeframes };
      }
      refresh();
      if (!isIntradayPriceStyle(cell.priceStyle)) return;
      if (info !== null) enter(cell.priceStyle, info);
      else cell.setPriceStyle(intradayPreviousOf(chart)?.priceStyle ?? 'candles');
    });
  }

  function checkMarket(): void {
    if (disposed) return;
    if (chart.market.symbol !== symbol) {
      if (cell.symbol !== chart.market.symbol) return;
      symbol = cell.symbol;
      loadInfo();
    } else if (expected !== undefined && chart.market.timeframe !== expected) {
      // 用户改了周期，保留新周期，只退出分时画法。
      cell.setPriceStyle(intradayPreviousOf(chart)?.priceStyle ?? 'candles');
    }
  }

  const offStyle = chart.on('priceStyle:change', ({ from, to }) => {
    cancel();
    const version = ++styleVersion;
    entryTimeframe = chart.market.timeframe;
    // 异步恢复 workspace 时，from 是初始化种子，不能盖掉文档保存的返回位置。
    if (!restoring && isIntradayPriceStyle(to)) {
      rememberIntradayPrevious(chart, { priceStyle: from, timeframe: chart.market.timeframe ?? cell.timeframe });
    }
    restoring = false;
    if (isActive()) options.onStyle?.(to, isIntradayPriceStyle(to) ? intradayPreviousOf(chart) : undefined);
    // Vela 在改画法之前同步通知，此时读取 priceStyle 仍是 from。
    queueMicrotask(() => {
      if (disposed || version !== styleVersion || cell.priceStyle !== to) return;
      if (!isIntradayPriceStyle(to)) leave();
      else if (info === null) cell.setPriceStyle(intradayPreviousOf(chart)?.priceStyle ?? 'candles');
      else if (info !== undefined && pending === undefined) enter(to, info);
      refresh();
    });
  });
  const offStart = chart.on('load:start', () => { queueMicrotask(checkMarket); });
  const offMarket = chart.on('market:changed', checkMarket);
  const offEnd = chart.on('load:end', () => { queueMicrotask(checkMarket); });
  loadInfo();
  return {
    refresh,
    dispose() {
      disposed = true;
      offStyle();
      offStart();
      offMarket();
      offEnd();
      leave();
    },
  };
}

export function bindIntradayWorkspace(workspace: VelaWorkspace, options: IntradayOptions): () => void {
  const bindings = new Map<string, ReturnType<typeof bindCell>>();
  function attach(cell: ChartCell): void {
    bindings.set(cell.id, bindCell(workspace, cell, options));
  }
  if (options.previous !== undefined) rememberIntradayPrevious(workspace.active.chart, options.previous);
  for (const cell of workspace.cells()) attach(cell);
  const created = workspace.on('cell:created', ({ id }) => {
    const cell = workspace.cell(id);
    if (cell !== undefined) attach(cell);
  });
  const destroyed = workspace.on('cell:destroyed', ({ id }) => {
    bindings.get(id)?.dispose();
    bindings.delete(id);
  });
  const active = workspace.on('cell:active', ({ id }) => { bindings.get(id)?.refresh(); });
  return () => {
    created();
    destroyed();
    active();
    for (const binding of bindings.values()) binding.dispose();
    bindings.clear();
  };
}
