/**
 * 会话面板 hover 里的轻量 K 线 / 分时。
 *
 * 只取 Vela 的图表面：无顶栏、无画线、无周期切换、无鼠标交互。数据先看历史，
 * 再用页面唯一的 `sharedMarketStream()` 订阅形成中的 bar；组件卸载、卡片收起或
 * 页面不可见时退订并销毁图。历史由 `quote-chart-data` 预取并短暂复用。
 *
 * @module dsh-invest/client/components/quote-hover-chart
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { OHLCV, Vela } from '@luxalgo/vela';
import { UP_DOWN_PALETTES } from '../color-scheme.ts';
import { sharedMarketStream } from '../chart/market-stream.ts';
import { readDocumentTheme } from '../chart/theme.ts';
import {
  loadQuoteChartData,
  type QuoteChartData,
  type QuoteChartTarget,
} from '../quote-chart-data.ts';
import type { QuoteChartPlan } from '../quote-chart-plan.ts';
import { aggregateBars, quoteHoverDisplayOf } from '../quote-chart-display.ts';

/** 图表状态；e2e 用 `data-status` 断言。 */
export type QuoteHoverChartStatus = 'loading' | 'ready' | 'empty' | 'error';

/** 卡片传入的文案；核心不拥有这些键。 */
export interface QuoteHoverChartLabels {
  readonly loading: string;
  readonly empty: string;
  readonly error: string;
}

/** hover K 线入参。 */
export interface QuoteHoverChartProps {
  readonly target: QuoteChartTarget;
  readonly locale: 'zh' | 'en';
  readonly colorScheme?: 'cn' | 'intl';
  /** 卡片收起/面板隐藏时停订阅。 */
  readonly active?: boolean;
  /** 线色基准（与卡片涨跌幅同一基准）；缺省按区间首价判断。 */
  readonly previousClose?: number;
  readonly labels: QuoteHoverChartLabels;
}

function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex === null) return color;
  const value = Number.parseInt(hex[1]!, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function upOf(data: QuoteChartData, previousClose: number | undefined): boolean {
  const last = data.bars[data.bars.length - 1]?.close;
  if (last === undefined) return true;
  if (previousClose !== undefined && Number.isFinite(previousClose) && previousClose > 0) {
    return last >= previousClose;
  }
  const first = data.bars[0];
  return first === undefined || last >= (first.open ?? first.close);
}

function sameBar(left: OHLCV, right: OHLCV): boolean {
  return left.time === right.time
    && left.open === right.open
    && left.high === right.high
    && left.low === right.low
    && left.close === right.close
    && left.volume === right.volume;
}

function mergeBar(bars: readonly OHLCV[], incoming: OHLCV): OHLCV[] {
  const last = bars[bars.length - 1];
  if (last === undefined || incoming.time > last.time) {
    return [...bars, incoming];
  }
  if (incoming.time === last.time) {
    if (sameBar(last, incoming)) return [...bars];
    return [...bars.slice(0, -1), incoming];
  }
  const next = bars.slice();
  const index = next.findIndex((bar) => bar.time >= incoming.time);
  if (index === -1) {
    next.push(incoming);
  } else if (next[index]!.time === incoming.time) {
    if (sameBar(next[index]!, incoming)) return next;
    next[index] = incoming;
  } else {
    next.splice(index, 0, incoming);
  }
  return next;
}

/**
 * 轻量 hover K 线 / 分时。
 * @param props - 标的、语言、配色、昨收与状态文案。
 * @returns 图表容器与加载/空/失败文案。
 */
export function QuoteHoverChart(props: QuoteHoverChartProps): ReactElement {
  const [status, setStatus] = useState<QuoteHoverChartStatus>('loading');
  const [mode, setMode] = useState<QuoteChartPlan['mode'] | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    active = true,
    colorScheme = 'cn',
    locale,
    labels,
    previousClose,
    target,
  } = props;

  useEffect(() => {
    const container = containerRef.current;
    if (active !== true || container === null) return undefined;
    setStatus('loading');
    setMode(undefined);
    let disposed = false;
    let chart: Vela | undefined;
    let liveData: QuoteChartData | undefined;
    let stopLive: (() => void) | undefined;
    let sourceBars: OHLCV[] = [];
    let bars: OHLCV[] = [];
    let displayIntervalMs = 60_000;
    let displayOrigin = 0;
    let displayTimeframe = '1';
    let liveTimer: ReturnType<typeof setTimeout> | undefined;
    let fitTimer: ReturnType<typeof setTimeout> | undefined;
    let view: 'ALL' | { from: number; to: number } = 'ALL';
    let flushing = false;
    let dirty = false;

    const stopLiveNow = (): void => {
      stopLive?.();
      stopLive = undefined;
    };

    const frameView = (instance: Vela | undefined): void => {
      if (instance === undefined) return;
      try {
        if (typeof view === 'string') instance.setVisibleRangePreset(view);
        else instance.setVisibleRange(view);
      } catch {
        // 旧 renderer 没有这个入口；视口保持原样。
      }
    };

    const startLive = (): void => {
      if (disposed || chart === undefined || liveData === undefined || stopLive !== undefined) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const data = liveData;
      const identity = data.identity;
      stopLive = sharedMarketStream().subscribe({
        venue: target.venue,
        ticker: target.ticker,
        timeframe: data.plan.timeframe,
        ...(identity === undefined
          ? {}
          : {
            family: identity.family,
            ...(identity.contract === undefined ? {} : { contract: identity.contract }),
          }),
      }, (bar) => {
        if (disposed) return;
        sourceBars = mergeBar(sourceBars, bar);
        if (sourceBars.length > data.plan.limit) sourceBars = sourceBars.slice(-data.plan.limit);
        bars = aggregateBars(sourceBars, displayIntervalMs, displayOrigin);
        container.dataset.sourceBars = String(sourceBars.length);
        container.dataset.chartBars = String(bars.length);
        if (liveTimer !== undefined) return;
        liveTimer = setTimeout(() => {
          liveTimer = undefined;
          flush();
        }, 160);
      }, () => {
        // 实时失败保留已有历史；下一次订阅由宿主的连接状态自己接回。
      });
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') stopLiveNow();
      else startLive();
    };

    const flush = (): void => {
      if (disposed || chart === undefined) return;
      if (flushing) {
        dirty = true;
        return;
      }
      flushing = true;
      dirty = false;
      void chart.setMarket({ data: bars.slice(), timeframe: displayTimeframe, visibleRange: view }).then(() => {
        if (disposed) return;
        frameView(chart);
      }).catch(() => undefined).finally(() => {
        flushing = false;
        if (dirty) {
          dirty = false;
          if (liveTimer === undefined) {
            liveTimer = setTimeout(() => {
              liveTimer = undefined;
              flush();
            }, 0);
          }
        }
      });
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    container.inert = true;

    const run = async (): Promise<void> => {
      try {
        const data = await loadQuoteChartData(target, locale);
        if (disposed) return;
        sourceBars = [...data.bars];
        if (sourceBars.length === 0) {
          setStatus('empty');
          return;
        }
        const display = quoteHoverDisplayOf(sourceBars, data.plan);
        bars = display.bars;
        displayIntervalMs = display.intervalMs;
        displayOrigin = display.origin;
        displayTimeframe = display.timeframe;
        container.dataset.sourceBars = String(sourceBars.length);
        container.dataset.chartBars = String(bars.length);
        container.dataset.interval = displayTimeframe;
        setMode(data.plan.mode);
        const [{ Vela: VelaClass }, { ensureVelaLocales, velaLocaleOf }] = await Promise.all([
          import('@luxalgo/vela'),
          import('../chart/vela-locale.ts'),
        ]);
        if (disposed) return;
        ensureVelaLocales();
        const palette = UP_DOWN_PALETTES[colorScheme] ?? UP_DOWN_PALETTES.cn;
        const lineColor = upOf(data, previousClose) ? palette.up : palette.down;
        const isLine = data.plan.priceStyle === 'line';
        view = data.plan.from !== undefined && data.plan.to !== undefined
          ? { from: data.plan.from, to: data.plan.to }
          : 'ALL';
        const instance = new VelaClass(container, {
          data: bars.slice(),
          locale: velaLocaleOf(locale),
          theme: readDocumentTheme(),
          priceStyle: isLine ? 'area' : 'candles',
          timeframe: displayTimeframe,
          visibleRange: view,
          height: '100%',
          volume: false,
          drawings: false,
          live: false,
          currentPriceLine: true,
          animations: false,
          upColor: palette.up,
          downColor: palette.down,
        });
        chart = instance;
        await instance.ready();
        if (disposed) return;
        try {
          instance.renderer.applyConfig({
            layout: { background: 'transparent' },
            grid: {
              vertLines: { visible: false, color: 'rgba(127, 127, 127, 0.12)' },
              horzLines: { visible: true, color: 'rgba(127, 127, 127, 0.14)' },
            },
            candles: {
              upColor: palette.up,
              downColor: palette.down,
              borderUpColor: palette.up,
              borderDownColor: palette.down,
              wickUpColor: palette.up,
              wickDownColor: palette.down,
            },
            area: {
              lineColor,
              width: 1.5,
              topColor: withAlpha(lineColor, 0.18),
              bottomColor: 'rgba(0, 0, 0, 0)',
            },
            series: { style: isLine ? 'area' : 'candles' },
            priceScale: {
              labelsVisible: true,
              currentPriceLine: true,
              priceLabel: true,
              countdown: false,
              animateLastPrice: false,
              log: false,
              invert: false,
              mode: 'price',
            },
            timeScale: { timezone: data.plan.clock?.timezone ?? browserTimeZone() },
            crosshair: {
              color: 'rgba(127, 127, 127, 0.65)',
              width: 1,
              style: 'dashed',
              opacity: 0.9,
              labelBackground: 'rgba(76, 141, 255, 0.9)',
            },
            animations: { zoom: false, pan: false, autoscale: true, intro: false },
            margins: { top: 0.08, bottom: 0.12, right: 1 },
          });
        } catch {
          // 旧 renderer 不认某个配置项时保留构造参数里的默认值。
        }
        try {
          instance.renderer.set({ currentPriceLine: true });
        } catch {
          // 旧 renderer 没有这个运行时开关。
        }
        frameView(instance);
        fitTimer = setTimeout(() => {
          if (disposed) return;
          frameView(instance);
        }, 0);
        setStatus('ready');
        liveData = data;
        startLive();
      } catch {
        if (disposed) return;
        setStatus('error');
      }
    };
    void run();

    return () => {
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      stopLiveNow();
      if (liveTimer !== undefined) clearTimeout(liveTimer);
      if (fitTimer !== undefined) clearTimeout(fitTimer);
      const instance = chart;
      chart = undefined;
      try {
        instance?.destroy();
      } catch {
        // 图已经销毁或 renderer 已经卸载，无需再传播。
      }
      container.inert = false;
    };
  }, [
    active,
    colorScheme,
    locale,
    previousClose,
    target.family,
    target.market,
    target.ticker,
    target.venue,
  ]);

  const stateLabel = status === 'loading'
    ? labels.loading
    : status === 'empty'
      ? labels.empty
      : status === 'error' ? labels.error : undefined;
  return (
    <div
      className={`dsh-invest-quote-chart${status === 'ready' ? ' is-ready' : ''}`}
      data-testid="quote-hover-chart"
      data-status={status}
      data-mode={mode}
    >
      <div ref={containerRef} className="dsh-invest-quote-chart-canvas" aria-hidden="true" />
      {stateLabel === undefined ? null : (
        <div className="dsh-invest-quote-chart-state" role="status">
          {status === 'loading' ? <span className="dsh-invest-quote-chart-spinner" aria-hidden="true" /> : null}
          <span>{stateLabel}</span>
        </div>
      )}
    </div>
  );
}
