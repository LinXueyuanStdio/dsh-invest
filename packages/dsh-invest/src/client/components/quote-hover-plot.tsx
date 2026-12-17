/**
 * hover K 线 / 分时的手绘 SVG。
 *
 * 图只读：不处理鼠标，不加载 Vela。横轴按交易窗口压缩，A 股午休在同一个横坐标
 * 上分成 11:30 / 13:00 两端；纵轴、网格、面积、当前价虚线和均价线都在这一层。
 *
 * @module dsh-invest/client/components/quote-hover-plot
 */

import { useId, type ReactElement } from 'react';
import type { OHLCV } from '@luxalgo/vela';
import { UP_DOWN_PALETTES } from '../color-scheme.ts';
import type { QuoteChartPlan } from '../quote-chart-plan.ts';
import {
  averagePriceSeries,
  priceScaleOf,
  ratioInWindows,
  sessionAxisOf,
  sessionWindowsOf,
  type HoverTrend,
  type HoverWindow,
} from '../quote-hover-chart-model.ts';

/** 图内文案；loading/empty/error 留在外层的图状态里。 */
export interface QuoteHoverPlotLabels {
  readonly average: string;
  readonly prevClose: string;
  readonly open: string;
  readonly lunch: string;
  readonly intraday: string;
  readonly window: string;
}

/** hover 图入参。 */
export interface QuoteHoverPlotProps {
  readonly bars: readonly OHLCV[];
  readonly plan: QuoteChartPlan;
  readonly origin: number;
  readonly intervalMs: number;
  readonly width: number;
  readonly height: number;
  readonly locale: 'zh' | 'en';
  readonly colorScheme: 'cn' | 'intl';
  readonly trend: HoverTrend;
  readonly currentPrice?: number;
  readonly referencePrice?: number;
  readonly referenceLabel?: string;
  /** 卡片头部的当日事实；即使分时线没扫到，纵轴也要容纳它们。 */
  readonly factOpen?: number;
  readonly factHigh?: number;
  readonly factLow?: number;
  /** 小走势列已经算好的均价；`null` 表示没有均价线，不要用 bar 再算一条。 */
  readonly averageValues?: readonly number[] | null;
  /** 小走势列给的整场横轴；盘中也要把未来的半场留出来。 */
  readonly sessionWindows?: readonly (readonly [number, number])[];
  /** 数据断档时是否连线。分时按交易时段压缩，理线；连续市场按真实时间断线。 */
  readonly connectGaps?: boolean;
  readonly labels: QuoteHoverPlotLabels;
}

const NEUTRAL = '#8a8f98';
const PLOT_LEFT = 2;
const PLOT_TOP = 18;
const BOTTOM_AXIS = 30;

function finite(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function localeTag(locale: 'zh' | 'en'): string {
  return locale === 'zh' ? 'zh-CN' : 'en-US';
}

function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

function partsOf(time: number, timezone: string, locale: 'zh' | 'en'): Record<string, string> {
  try {
    const formatter = new Intl.DateTimeFormat(localeTag(locale), {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return Object.fromEntries(formatter.formatToParts(time).map((part) => [part.type, part.value]));
  } catch {
    return {};
  }
}

function formatClock(time: number, timezone: string, locale: 'zh' | 'en'): string {
  const parts = partsOf(time, timezone, locale);
  return parts.hour === undefined || parts.minute === undefined
    ? '--:--'
    : `${parts.hour}:${parts.minute}`;
}

function formatDay(time: number, timezone: string, locale: 'zh' | 'en'): string {
  const parts = partsOf(time, timezone, locale);
  return parts.month === undefined || parts.day === undefined
    ? '--'
    : `${parts.month}-${parts.day}`;
}

function formatPriceText(value: number | undefined, locale: 'zh' | 'en'): string {
  if (!finite(value)) return '—';
  const digits = value === 0 || Math.abs(value) >= 1 ? 2 : 4;
  try {
    return new Intl.NumberFormat(localeTag(locale), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return value.toFixed(digits);
  }
}

function decimalsOfStep(step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return 0;
  return Math.min(8, Math.max(0, Math.ceil(-Math.log10(step))));
}

function formatAxisPrice(value: number, step: number, locale: 'zh' | 'en'): string {
  const digits = decimalsOfStep(step);
  try {
    return new Intl.NumberFormat(localeTag(locale), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return value.toFixed(digits);
  }
}

function estimateWidth(text: string, size: number): number {
  let width = 0;
  for (const char of text) {
    width += (char.codePointAt(0) ?? 0) > 0x2e80 ? size : size * 0.56;
  }
  return width;
}

function linePath(points: ReadonlyArray<{ readonly x: number; readonly y: number }>): string {
  if (points.length === 0) return '';
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
}

function areaPath(
  points: ReadonlyArray<{ readonly x: number; readonly y: number }>,
  baseline: number,
): string {
  if (points.length < 2) return '';
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${linePath(points)} L${last.x.toFixed(2)} ${baseline.toFixed(2)} L${first.x.toFixed(2)} ${baseline.toFixed(2)} Z`;
}

interface Priced {
  readonly ratio: number;
  readonly value: number;
}

function scaledPoints(
  points: readonly Priced[],
  xOf: (ratio: number) => number,
  yOf: (value: number) => number,
): Array<{ readonly x: number; readonly y: number }> {
  return points.map((point) => ({ x: xOf(point.ratio), y: yOf(point.value) }));
}

function contiguousSegments(
  bars: readonly OHLCV[],
  intervalMs: number,
  connect: boolean,
): readonly (readonly OHLCV[])[] {
  if (bars.length === 0) return [];
  if (connect) return [bars];
  const gap = Math.max(1, intervalMs) * 1.5;
  const segments: OHLCV[][] = [];
  let current: OHLCV[] = [];
  for (const bar of bars) {
    const previous = current[current.length - 1];
    if (previous !== undefined && bar.time - previous.time > gap) {
      if (current.length > 0) segments.push(current);
      current = [];
    }
    current.push(bar);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

/**
 * hover K 线 / 分时。
 * @param props - 图的数据、窗口与颜色。
 * @returns SVG 节点。
 */
export function QuoteHoverPlot(props: QuoteHoverPlotProps): ReactElement {
  const {
    bars,
    labels,
    locale,
    plan,
    colorScheme,
    currentPrice,
    factHigh,
    factLow,
    factOpen,
    referenceLabel,
    referencePrice,
    trend,
    height: rawHeight,
    intervalMs,
    origin,
    width: rawWidth,
  } = props;
  const width = Math.max(160, rawWidth);
  const height = Math.max(120, rawHeight);
  const timezone = plan.clock?.timezone ?? browserTimeZone();
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const gradientId = `dsh-invest-quote-area-${id}`;
  const clipId = `dsh-invest-quote-clip-${id}`;
  const palette = UP_DOWN_PALETTES[colorScheme] ?? UP_DOWN_PALETTES.cn;
  const trendColor = trend === 'flat'
    ? NEUTRAL
    : trend === 'up' ? palette.up : palette.down;
  const last = bars[bars.length - 1];
  const lastEnd = last === undefined ? origin : last.time + intervalMs;
  const domainTo = plan.to === undefined ? lastEnd : Math.min(lastEnd, plan.to);
  const hasBars = bars.length > 0 && Number.isFinite(origin) && domainTo > origin;
  const suppliedWindows: HoverWindow[] | undefined = props.sessionWindows?.map(([from, to]) => ({ from, to }));
  const windows: HoverWindow[] = suppliedWindows ?? (plan.mode === 'intraday'
    ? sessionWindowsOf(plan.clock, origin, domainTo)
    : []);
  const sessionMode = plan.mode === 'intraday' && windows.length > 0;
  const ratioOf = (time: number): number => {
    if (!hasBars) return 0;
    if (sessionMode) return ratioInWindows(time, windows);
    return clamp((time - origin) / (domainTo - origin), 0, 1);
  };
  const average = props.averageValues === null
    ? undefined
    : props.averageValues !== undefined
      ? (props.averageValues.length === bars.length ? props.averageValues : undefined)
      : plan.mode === 'intraday' && hasBars ? averagePriceSeries(bars) : undefined;
  const lastClose = last?.close;
  const current = finite(currentPrice) ? currentPrice : lastClose;
  const reference = finite(referencePrice) ? referencePrice : undefined;
  const values: number[] = [];
  for (const bar of bars) values.push(bar.high, bar.low);
  if (average !== undefined) values.push(...average);
  if (finite(current)) values.push(current);
  if (reference !== undefined) values.push(reference);
  if (finite(factOpen)) values.push(factOpen);
  if (finite(factHigh)) values.push(factHigh);
  if (finite(factLow)) values.push(factLow);
  const plotHeight = Math.max(24, height - PLOT_TOP - BOTTOM_AXIS);
  const scale = priceScaleOf(
    values.length === 0 ? 0 : Math.min(...values),
    values.length === 0 ? 1 : Math.max(...values),
    clamp(Math.floor(plotHeight / 26), 2, 4),
  );
  const currentLabel = formatPriceText(current, locale);
  const tickLabels = scale.ticks.map((tick) => ({
    tick,
    label: formatAxisPrice(tick, scale.step, locale),
  }));
  const priceAxisWidth = Math.min(
    Math.max(42, Math.ceil(Math.max(
      ...tickLabels.map((one) => one.label.length),
    ) * 4.8) + 8),
    Math.max(42, width * 0.42),
  );
  const plotRight = width - priceAxisWidth;
  const plotWidth = Math.max(20, plotRight - PLOT_LEFT);
  const plotBottom = PLOT_TOP + plotHeight;
  const xOf = (ratio: number): number => PLOT_LEFT + clamp(ratio, 0, 1) * plotWidth;
  const yOf = (value: number): number => {
    const span = scale.max - scale.min || 1;
    return plotBottom - ((value - scale.min) / span) * plotHeight;
  };
  const currentY = finite(current) ? yOf(current) : undefined;
  const tickYs = tickLabels.map((one) => ({ ...one, y: yOf(one.tick) }));
  const axis = sessionMode ? sessionAxisOf(windows) : undefined;
  const linearTicks = sessionMode
    ? []
    : [0, 0.5, 1].map((ratio) => ({
      ratio,
      time: origin + (domainTo - origin) * ratio,
    }));
  const axisY = height - 8;
  const dateY = height - 19;
  const rangeLabel = plan.mode === 'intraday'
    ? `${formatDay(sessionMode ? windows[0]!.from : origin, timezone, locale)} · ${labels.intraday}`
    : plan.mode === 'window' ? labels.window : '';

  const connectGaps = props.connectGaps ?? plan.mode === 'intraday';
  const segments = contiguousSegments(bars, intervalMs, connectGaps);
  const pricePaths: Array<{ readonly line: string; readonly area: string }> = [];
  if (hasBars) {
    for (const segment of segments) {
      const first = segment[0];
      if (first === undefined) continue;
      const points: Priced[] = [{ ratio: ratioOf(first.time), value: first.open }];
      for (const bar of segment) {
        points.push({ ratio: ratioOf(bar.time + intervalMs), value: bar.close });
      }
      const scaled = scaledPoints(points, xOf, yOf);
      pricePaths.push({
        line: linePath(scaled),
        area: areaPath(scaled, plotBottom),
      });
    }
  }
  const averagePoints: Priced[] = [];
  if (average !== undefined && hasBars) {
    bars.forEach((bar, index) => {
      averagePoints.push({ ratio: ratioOf(bar.time + intervalMs), value: average[index] ?? bar.close });
    });
  }
  const averageScaled = scaledPoints(averagePoints, xOf, yOf);
  const clipIdRef = `url(#${clipId})`;
  const gradientRef = `url(#${gradientId})`;
  const averageLine = linePath(averageScaled);
  const candlesUpWicks: string[] = [];
  const candlesDownWicks: string[] = [];
  const candlesUpBodies: string[] = [];
  const candlesDownBodies: string[] = [];
  if (hasBars && plan.priceStyle !== 'line') {
    for (const bar of bars) {
      const xStart = xOf(ratioOf(bar.time));
      const xEnd = xOf(ratioOf(bar.time + intervalMs));
      const x = (xStart + xEnd) / 2;
      const bodyWidth = Math.max(0.5, (xEnd - xStart) * 0.68);
      const yHigh = yOf(bar.high);
      const yLow = yOf(bar.low);
      const yOpen = yOf(bar.open);
      const yClose = yOf(bar.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(0.6, Math.abs(yOpen - yClose));
      const up = bar.close >= bar.open;
      const wick = `M${x.toFixed(2)} ${yHigh.toFixed(2)} L${x.toFixed(2)} ${yLow.toFixed(2)}`;
      const body = `M${(x - bodyWidth / 2).toFixed(2)} ${bodyTop.toFixed(2)} h${bodyWidth.toFixed(2)} v${bodyHeight.toFixed(2)} h${(-bodyWidth).toFixed(2)} Z`;
      (up ? candlesUpWicks : candlesDownWicks).push(wick);
      (up ? candlesUpBodies : candlesDownBodies).push(body);
    }
  }
  const legendNodes: ReactElement[] = [];
  let cursor = PLOT_LEFT;
  let legendKey = 0;
  const addLegendText = (text: string): void => {
    legendNodes.push(
      <text key={`legend-text-${legendKey}`} x={cursor} y={11} className="dsh-invest-quote-hover-legend-text">
        {text}
      </text>,
    );
    legendKey += 1;
    cursor += estimateWidth(text, 7.5) + 2;
  };
  const addLegendSwatch = (color: string, dashed: boolean): void => {
    legendNodes.push(
      <line
        key={`legend-line-${legendKey}`}
        x1={cursor}
        x2={cursor + 7}
        y1={8}
        y2={8}
        stroke={color}
        strokeWidth={1}
        strokeDasharray={dashed ? '2 2' : undefined}
      />,
    );
    legendKey += 1;
    cursor += 11;
  };
  if (rangeLabel !== '') {
    addLegendText(rangeLabel);
    cursor += 6;
  }
  if (average !== undefined) {
    addLegendSwatch(trendColor, true);
    addLegendText(labels.average);
    cursor += 6;
  }
  if (reference !== undefined) {
    addLegendSwatch(NEUTRAL, true);
    addLegendText(`${referenceLabel ?? labels.prevClose} ${formatPriceText(reference, locale)}`);
  }
  const xLabels: ReactElement[] = [];
  if (axis !== undefined) {
    for (const tick of axis.ticks) {
      const x = xOf(tick.ratio) + (tick.align === 'end' ? -2 : tick.align === 'start' ? 2 : 0);
      xLabels.push(
        <text
          key={`time-${tick.ratio}-${tick.align}`}
          x={x}
          y={axisY}
          textAnchor={tick.align === 'start' ? 'start' : tick.align === 'end' ? 'end' : 'middle'}
          className="dsh-invest-quote-hover-axis-text"
        >
          {formatClock(tick.time, timezone, locale)}
        </text>,
      );
    }
  } else {
    for (const tick of linearTicks) {
      const x = xOf(tick.ratio);
      xLabels.push(
        <text
          key={`date-${tick.ratio}`}
          x={x}
          y={dateY}
          textAnchor={tick.ratio === 0 ? 'start' : tick.ratio === 1 ? 'end' : 'middle'}
          className="dsh-invest-quote-hover-date-text"
        >
          {formatDay(tick.time, timezone, locale)}
        </text>,
        <text
          key={`time-${tick.ratio}`}
          x={x}
          y={axisY}
          textAnchor={tick.ratio === 0 ? 'start' : tick.ratio === 1 ? 'end' : 'middle'}
          className="dsh-invest-quote-hover-axis-text"
        >
          {formatClock(tick.time, timezone, locale)}
        </text>,
      );
    }
  }
  const currentPillWidth = Math.max(30, estimateWidth(currentLabel, 8) + 8);
  const currentPillX = Math.max(PLOT_LEFT + 1, plotRight - currentPillWidth - 2);
  return (
    <svg
      className="dsh-invest-quote-hover-svg"
      data-testid="quote-hover-chart-svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={PLOT_LEFT} y={PLOT_TOP} width={plotWidth} height={plotHeight} />
        </clipPath>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={trendColor} stopOpacity={plan.priceStyle === 'line' ? 0.2 : 0.11} />
          <stop offset="100%" stopColor={trendColor} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <g>{legendNodes}</g>
      {tickYs.map((one) => (
        <line
          key={`grid-${one.tick}`}
          x1={PLOT_LEFT}
          x2={plotRight}
          y1={one.y}
          y2={one.y}
          className="dsh-invest-quote-hover-grid"
        />
      ))}
      <line
        x1={PLOT_LEFT}
        x2={plotRight}
        y1={plotBottom}
        y2={plotBottom}
        className="dsh-invest-quote-hover-axis"
      />
      {sessionMode
        ? axis?.ticks.map((tick) => (
          <line
            key={`vgrid-${tick.ratio}-${tick.align}`}
            x1={xOf(tick.ratio)}
            x2={xOf(tick.ratio)}
            y1={PLOT_TOP}
            y2={plotBottom}
            className="dsh-invest-quote-hover-grid"
          />
        ))
        : linearTicks.map((tick) => (
          <line
            key={`vgrid-${tick.ratio}`}
            x1={xOf(tick.ratio)}
            x2={xOf(tick.ratio)}
            y1={PLOT_TOP}
            y2={plotBottom}
            className="dsh-invest-quote-hover-grid"
          />
        ))}
      <g clipPath={clipIdRef}>
        {reference !== undefined ? (
          <line
            x1={PLOT_LEFT}
            x2={plotRight}
            y1={yOf(reference)}
            y2={yOf(reference)}
            className="dsh-invest-quote-hover-reference"
          />
        ) : null}
        {pricePaths.map((path, index) => (
          path.area === '' ? null : <path key={`area-${index}`} d={path.area} fill={gradientRef} />
        ))}
        {plan.priceStyle === 'line'
          ? pricePaths.map((path, index) => (
            path.line === ''
              ? null
              : (
                <path
                  key={`line-${index}`}
                  d={path.line}
                  fill="none"
                  stroke={trendColor}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )
          ))
          : null}
        {averageLine !== '' ? (
          <path
            d={averageLine}
            fill="none"
            stroke={trendColor}
            strokeWidth={1}
            strokeOpacity={0.55}
            strokeDasharray="3 2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {plan.priceStyle !== 'line' ? (
          <g>
            <path
              d={candlesUpWicks.join(' ')}
              fill="none"
              stroke={palette.up}
              strokeWidth={0.6}
            />
            <path
              d={candlesDownWicks.join(' ')}
              fill="none"
              stroke={palette.down}
              strokeWidth={0.6}
            />
            <path d={candlesUpBodies.join(' ')} fill={palette.up} />
            <path d={candlesDownBodies.join(' ')} fill={palette.down} />
          </g>
        ) : null}
        {currentY !== undefined ? (
          <line
            x1={PLOT_LEFT}
            x2={plotRight}
            y1={currentY}
            y2={currentY}
            stroke={trendColor}
            strokeOpacity={0.85}
            strokeWidth={1}
            strokeDasharray="3 2"
          />
        ) : null}
        {axis?.breaks.map((ratio) => (
          <line
            key={`break-${ratio}`}
            x1={xOf(ratio)}
            x2={xOf(ratio)}
            y1={PLOT_TOP}
            y2={plotBottom}
            className="dsh-invest-quote-hover-reference"
          />
        ))}
      </g>
      {axis?.breaks.map((ratio) => (
        <text
          key={`lunch-${ratio}`}
          x={xOf(ratio)}
          y={dateY}
          textAnchor="middle"
          className="dsh-invest-quote-hover-date-text"
        >
          {labels.lunch}
        </text>
      ))}
      {tickYs.map((one) => (
        <text
          key={`price-${one.tick}`}
          x={plotRight + 4}
          y={one.y + 3}
          className="dsh-invest-quote-hover-axis-text"
        >
          {one.label}
        </text>
      ))}
      {currentY !== undefined ? (
        <g>
          <rect
            x={currentPillX}
            y={currentY - 7}
            width={currentPillWidth}
            height={14}
            rx={2}
            fill={trendColor}
          />
          <text
            data-testid="quote-hover-chart-current-price"
            x={currentPillX + currentPillWidth / 2}
            y={currentY + 3}
            textAnchor="middle"
            className="dsh-invest-quote-hover-pill-text"
          >
            {currentLabel}
          </text>
        </g>
      ) : null}
      {xLabels}
    </svg>
  );
}
