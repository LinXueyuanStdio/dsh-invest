/**
 * 会话面板 hover 里的轻量 K 线 / 分时。
 *
 * 图用 SVG 直接画，只保留数据、视口与实时订阅；组件卸载、卡片收起或页面不可见
 * 时退订。历史由 `quote-chart-data` 预取并短暂复用。
 *
 * @module dsh-invest/client/components/quote-hover-chart
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { sharedMarketStream } from '../chart/market-stream.ts';
import {
  loadQuoteChartData,
  type QuoteChartData,
  type QuoteChartTarget,
} from '../quote-chart-data.ts';
import type { QuoteChartPlan } from '../quote-chart-plan.ts';
import { aggregateBars, quoteHoverDisplayOf } from '../quote-chart-display.ts';
import type { HoverTrend } from '../quote-hover-chart-model.ts';
import { QuoteHoverPlot, type QuoteHoverPlotLabels } from './quote-hover-plot.tsx';

/** 图表状态；e2e 用 `data-status` 断言。 */
export type QuoteHoverChartStatus = 'loading' | 'ready' | 'empty' | 'error';

/** 卡片传入的文案；核心不拥有这些键。 */
export interface QuoteHoverChartLabels extends QuoteHoverPlotLabels {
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
  /** 分时/回退窗口的昨收参考线。 */
  readonly previousClose?: number;
  /** 连续市场 24h 窗口的开盘参考线。 */
  readonly openPrice?: number;
  /** 卡片头部的当前价；缺省取最后一根 close。 */
  readonly currentPrice?: number;
  /** 卡片涨跌方向；缺省按当前价、参考价与首根判断。 */
  readonly trend?: HoverTrend;
  readonly labels: QuoteHoverChartLabels;
}

function finiteNumber(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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

function trendOfBars(bars: readonly OHLCV[], reference: number | undefined): HoverTrend {
  const last = bars[bars.length - 1]?.close;
  if (!finiteNumber(last)) return 'flat';
  if (finiteNumber(reference) && reference > 0) {
    return last > reference ? 'up' : last < reference ? 'down' : 'flat';
  }
  const first = bars[0];
  if (first === undefined) return 'flat';
  const start = first.open ?? first.close;
  return last > start ? 'up' : last < start ? 'down' : 'flat';
}

interface HoverChartState {
  readonly plan: QuoteChartPlan;
  readonly bars: readonly OHLCV[];
  readonly origin: number;
  readonly intervalMs: number;
}

/**
 * 轻量 hover K 线 / 分时。
 * @param props - 标的、语言、配色、参考价与状态文案。
 * @returns 图表容器与加载/空/失败文案。
 */
export function QuoteHoverChart(props: QuoteHoverChartProps): ReactElement {
  const [status, setStatus] = useState<QuoteHoverChartStatus>('loading');
  const [mode, setMode] = useState<QuoteChartPlan['mode'] | undefined>(undefined);
  const [chart, setChart] = useState<HoverChartState | undefined>(undefined);
  const [size, setSize] = useState({ width: 240, height: 156 });
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    active = true,
    colorScheme = 'cn',
    currentPrice,
    labels,
    locale,
    openPrice,
    previousClose,
    target,
    trend,
  } = props;

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return undefined;
    let disposed = false;
    const applySize = (width: number, height: number): void => {
      if (disposed || !(width > 0) || !(height > 0)) return;
      setSize((previous) => Math.abs(previous.width - width) < 0.5 && Math.abs(previous.height - height) < 0.5
        ? previous
        : { width, height });
    };
    const measure = (): void => {
      const rect = container.getBoundingClientRect();
      applySize(rect.width, rect.height);
    };
    container.inert = true;
    measure();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect !== undefined) applySize(rect.width, rect.height);
      });
      observer.observe(container);
      return () => {
        disposed = true;
        observer.disconnect();
        container.inert = false;
      };
    }
    window.addEventListener('resize', measure);
    return () => {
      disposed = true;
      window.removeEventListener('resize', measure);
      container.inert = false;
    };
  }, []);

  useEffect(() => {
    if (active !== true) return undefined;
    const container = containerRef.current;
    if (container === null) return undefined;
    let disposed = false;
    let liveData: QuoteChartData | undefined;
    let stopLive: (() => void) | undefined;
    let sourceBars: OHLCV[] = [];
    let display = { intervalMs: 60_000, origin: 0 };
    let liveTimer: ReturnType<typeof setTimeout> | undefined;

    const stopLiveNow = (): void => {
      stopLive?.();
      stopLive = undefined;
    };

    const startLive = (): void => {
      if (disposed || liveData === undefined || stopLive !== undefined) return;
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
        const next = aggregateBars(sourceBars, display.intervalMs, display.origin);
        container.dataset.sourceBars = String(sourceBars.length);
        container.dataset.chartBars = String(next.length);
        if (liveTimer !== undefined) return;
        liveTimer = setTimeout(() => {
          liveTimer = undefined;
          if (disposed) return;
          setChart({
            plan: data.plan,
            bars: aggregateBars(sourceBars, display.intervalMs, display.origin),
            origin: display.origin,
            intervalMs: display.intervalMs,
          });
        }, 160);
      }, () => {
        // 实时失败保留已有历史；下一次订阅由宿主的连接状态自己接回。
      });
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') stopLiveNow();
      else startLive();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    setStatus('loading');
    setMode(undefined);
    setChart(undefined);
    container.dataset.sourceBars = '0';
    container.dataset.chartBars = '0';
    container.dataset.interval = '';

    const run = async (): Promise<void> => {
      try {
        const data = await loadQuoteChartData(target, locale);
        if (disposed) return;
        if (data.bars.length === 0) {
          setStatus('empty');
          return;
        }
        sourceBars = [...data.bars];
        const shown = quoteHoverDisplayOf(sourceBars, data.plan);
        display = {
          intervalMs: shown.intervalMs,
          origin: shown.origin,
        };
        liveData = data;
        container.dataset.sourceBars = String(sourceBars.length);
        container.dataset.chartBars = String(shown.bars.length);
        container.dataset.interval = shown.timeframe;
        setChart({
          plan: data.plan,
          bars: shown.bars,
          origin: shown.origin,
          intervalMs: shown.intervalMs,
        });
        setMode(data.plan.mode);
        setStatus('ready');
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
    };
  }, [
    active,
    locale,
    target.family,
    target.market,
    target.ticker,
    target.venue,
  ]);

  const referencePrice = chart === undefined
    ? undefined
    : chart.plan.mode === 'window' ? openPrice : previousClose;
  const referenceLabel = chart?.plan.mode === 'window' ? labels.open : labels.prevClose;
  const resolvedTrend = trend ?? (chart === undefined ? 'flat' : trendOfBars(chart.bars, referencePrice));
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
      <div ref={containerRef} className="dsh-invest-quote-chart-canvas" aria-hidden="true">
        {chart === undefined ? null : (
          <QuoteHoverPlot
            bars={chart.bars}
            plan={chart.plan}
            origin={chart.origin}
            intervalMs={chart.intervalMs}
            width={size.width}
            height={size.height}
            locale={locale}
            colorScheme={colorScheme}
            trend={resolvedTrend}
            {...(finiteNumber(currentPrice) ? { currentPrice } : {})}
            {...(finiteNumber(referencePrice) ? { referencePrice } : {})}
            {...(referenceLabel === undefined ? {} : { referenceLabel })}
            labels={labels}
          />
        )}
      </div>
      {stateLabel === undefined ? null : (
        <div className="dsh-invest-quote-chart-state" role="status">
          {status === 'loading' ? <span className="dsh-invest-quote-chart-spinner" aria-hidden="true" /> : null}
          <span>{stateLabel}</span>
        </div>
      )}
    </div>
  );
}
