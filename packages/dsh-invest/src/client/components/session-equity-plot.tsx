/**
 * 账户市值曲线的只读 SVG。
 *
 * 版式对齐会话面板的权益 hover SVG：左值轴、右相对区间起点的百分比轴、
 * 当前值胶囊与起点参考线均可读；悬停再补时间、权益和区间回报。
 * 交互（缩放、拖动、十字线）由外层卡片持有，这里只画。
 *
 * @module dsh-invest/client/components/session-equity-plot
 */

import { useId, type ReactElement } from 'react';
import {
  equityTimeText, equityTimeTicks,
  type EquityChartPoint,
  type EquityGuide,
  type EquityTimeDomain,
} from '../chart/equity-chart.ts';
import { formatPct, type PnlTone } from '../trading-format.ts';

/** 绘图区的上下留白；左右刻度叠在绘图区里，跟现有 hover 图一致。 */
const TOP = 10;
const BOTTOM = 24;
const AXIS_INSET = 4;
const X_INSET = 4;
const PILL_HEIGHT = 14;
const HOVER_HEIGHT = 32;

/** 曲线入参。 */
export interface SessionEquityPlotProps {
  /** 已按时间升序的权益点（包含视口外的相邻点，用于把线连到边缘）。 */
  readonly points: readonly EquityChartPoint[];
  readonly domain: EquityTimeDomain;
  readonly guides: readonly EquityGuide[];
  readonly width: number;
  readonly height: number;
  readonly locale: 'zh' | 'en';
  readonly currency: string;
  readonly formatAmount: (value: number) => string;
  /** 当前悬停点在 `points` 里的下标。 */
  readonly hoverIndex?: number;
  /** 无障碍名称。 */
  readonly label: string;
  /** 右轴百分比与悬停回报的基准；缺省只画左值轴。 */
  readonly percentBase?: number;
  /** 相对区间起点的涨跌方向；决定曲线、面积与当前值标签的配色。 */
  readonly tone?: PnlTone;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function labelWidth(text: string): number {
  return text.length * 5.2;
}

function pillWidth(text: string): number {
  return Math.max(30, labelWidth(text) + 10);
}

function toneColorOf(tone: PnlTone | undefined): string {
  if (tone === 'up') return 'var(--dsh-invest-up, #f6465d)';
  if (tone === 'down') return 'var(--dsh-invest-down, #0ecb81)';
  return 'var(--dsw-alias-label-tertiary, #8a8f98)';
}

function hoverTimeText(at: number, span: number, locale: 'zh' | 'en'): string {
  const tag = locale === 'zh' ? 'zh-CN' : 'en-US';
  const day = 86_400_000;
  const options: Intl.DateTimeFormatOptions = span <= day
    ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }
    : span <= 30 * day
      ? { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
      : { year: 'numeric', month: '2-digit', day: '2-digit' };
  try {
    return new Intl.DateTimeFormat(tag, options).format(at);
  } catch {
    return new Date(at).toISOString().slice(0, 19).replace('T', ' ');
  }
}

/**
 * 账户市值曲线。
 * @param props - 数据、视口与尺寸。
 * @returns SVG 节点。
 */
export function SessionEquityPlot(props: SessionEquityPlotProps): ReactElement {
  const { points, domain, guides, width, height, locale, currency, formatAmount, hoverIndex, label, percentBase, tone } = props;
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const gradientId = `dsh-invest-session-equity-area-${id}`;
  const clipId = `dsh-invest-session-equity-clip-${id}`;
  const plotHeight = Math.max(24, height - TOP - BOTTOM);
  const plotBottom = TOP + plotHeight;
  const span = domain.to - domain.from;
  const plotLeft = X_INSET;
  const plotRight = Math.max(plotLeft, width - X_INSET);
  const xOf = (time: number): number => span > 0
    ? plotLeft + ((time - domain.from) / span) * (plotRight - plotLeft)
    : (plotLeft + plotRight) / 2;

  const inDomain = points.filter((point) => point.at >= domain.from && point.at <= domain.to);
  const basis = inDomain.length > 0 ? inDomain : points;
  const values: number[] = basis.map((point) => point.equity);
  for (const guide of guides) if (Number.isFinite(guide.price)) values.push(guide.price);
  if (percentBase !== undefined && Number.isFinite(percentBase)) values.push(percentBase);
  const min = values.length > 0 ? Math.min(...values) : 0;
  const max = values.length > 0 ? Math.max(...values) : 1;
  const range = max - min;
  const pad = range > 0 ? range * 0.08 : Math.max(Math.abs(max), 1) * 0.01;
  const low = min - pad;
  const high = max + pad;
  const scaleSpan = high - low || 1;
  const yOf = (value: number): number => plotBottom - ((value - low) / scaleSpan) * plotHeight;

  /*
   * 和会话 hover SVG 一样只用「高、中、低、基准」四条刻度，不铺满整组 nice ticks；
   * 相邻刻度太近时让位，避免右轴标签叠字。基准刻度保证 0.00% 总能读到。
   */
  const tickValues: number[] = [];
  const addTick = (value: number | undefined): void => {
    if (value === undefined || !Number.isFinite(value)) return;
    if (tickValues.some((existing) => Math.abs(yOf(existing) - yOf(value)) < 14)) return;
    tickValues.push(value);
  };
  addTick(percentBase);
  addTick(high);
  addTick((high + low) / 2);
  addTick(low);
  tickValues.sort((left, right) => right - left);

  let firstInside = -1;
  let lastInside = -1;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    if (point.at < domain.from) continue;
    if (point.at > domain.to) break;
    if (firstInside === -1) firstInside = index;
    lastInside = index;
  }
  const segment = firstInside === -1
    ? []
    : points.slice(Math.max(0, firstInside - 1), Math.min(points.length, lastInside + 2));
  const coords = segment.map((point) => ({ x: xOf(point.at), y: yOf(point.equity) }));
  const line = coords.length >= 2
    ? coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ')
    : '';
  const firstCoord = coords[0];
  const lastCoord = coords[coords.length - 1];
  const area = line === '' || firstCoord === undefined || lastCoord === undefined
    ? ''
    : `${line} L ${lastCoord.x.toFixed(2)} ${plotBottom.toFixed(2)} L ${firstCoord.x.toFixed(2)} ${plotBottom.toFixed(2)} Z`;

  const timeTicks = equityTimeTicks(domain, clamp(Math.round(width / 110), 2, 6), locale);
  // 首尾时间贴边显示，整点刻度居中。先为两端留出完整文字宽度。
  const startLabel = equityTimeText(domain.from, span, locale);
  const endLabel = equityTimeText(domain.to, span, locale);
  const timeLabels = [{ time: domain.from, label: startLabel }];
  let nextLeft = plotLeft + labelWidth(startLabel) + 10;
  const endLeft = plotRight - labelWidth(endLabel);
  for (const tick of timeTicks) {
    const x = xOf(tick.time);
    const half = labelWidth(tick.label) / 2;
    if (x - half < nextLeft || x + half + 10 > endLeft) continue;
    timeLabels.push(tick);
    nextLeft = x + half + 10;
  }
  if (endLeft >= nextLeft) timeLabels.push({ time: domain.to, label: endLabel });
  const formatPercent = (value: number): string | undefined => {
    if (percentBase === undefined || !Number.isFinite(percentBase) || percentBase === 0) return undefined;
    return formatPct(((value - percentBase) / Math.abs(percentBase)) * 100);
  };

  const lastPoint = inDomain[inDomain.length - 1];
  const lastX = lastPoint === undefined ? undefined : xOf(lastPoint.at);
  const lastY = lastPoint === undefined ? undefined : yOf(lastPoint.equity);
  const currentText = lastPoint === undefined ? '' : formatAmount(lastPoint.equity);
  const leftLabelWidth = Math.max(0, ...tickValues.map((value) => labelWidth(formatAmount(value))));
  const currentWidth = pillWidth(currentText);
  const currentX = clamp(leftLabelWidth + 12, AXIS_INSET, Math.max(AXIS_INSET, width - currentWidth - AXIS_INSET));
  const currentPillY = lastY === undefined ? undefined : clamp(lastY - PILL_HEIGHT / 2, TOP, plotBottom - PILL_HEIGHT);

  const hovered = hoverIndex === undefined ? undefined : points[hoverIndex];
  const hoverAllowed = hovered !== undefined
    && hovered.at >= domain.from && hovered.at <= domain.to
    && Number.isFinite(hovered.equity);
  const hoverX = hoverAllowed ? xOf(hovered.at) : 0;
  const hoverY = hoverAllowed ? yOf(hovered.equity) : 0;
  const hoveredReturn = hoverAllowed ? formatPercent(hovered.equity) : undefined;
  const hoverLine = hoverAllowed
    ? `${formatAmount(hovered.equity)}${currency ? ' ' + currency : ''}${hoveredReturn === undefined ? '' : `  ${hoveredReturn}`}`
    : '';
  const hoverTime = hoverAllowed ? hoverTimeText(hovered.at, span, locale) : '';
  // 10px 等宽金额行包含币种和回报率，左右各留 8px。
  const hoverWidth = Math.ceil(Math.max(44, Math.max(labelWidth(hoverTime), hoverLine.length * 6.25) + 16));
  const hoverXOut = hoverX + 10 + hoverWidth > width - AXIS_INSET ? hoverX - 10 - hoverWidth : hoverX + 10;
  const hoverBoxX = clamp(hoverXOut, AXIS_INSET, Math.max(AXIS_INSET, width - hoverWidth - AXIS_INSET));
  const hoverBoxY = clamp(hoverY - HOVER_HEIGHT / 2, TOP, Math.max(TOP, plotBottom - HOVER_HEIGHT));

  const color = toneColorOf(tone);
  return (
    <svg
      className="dsh-invest-session-equity-svg"
      data-testid="session-equity-svg"
      data-tone={tone ?? 'flat'}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={0} y={TOP} width={width} height={plotHeight} />
        </clipPath>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {tickValues.map((value) => (
        <line
          key={`grid-${value}`}
          className="dsh-invest-session-equity-grid"
          x1={0}
          x2={width}
          y1={yOf(value)}
          y2={yOf(value)}
        />
      ))}
      <g clipPath={`url(#${clipId})`}>
        {guides.map((guide, index) => (
          <line
            key={`guide-${index}-${guide.price}`}
            className="dsh-invest-session-equity-guide"
            data-testid="session-equity-guide"
            data-price={guide.price}
            x1={0}
            x2={width}
            y1={yOf(guide.price)}
            y2={yOf(guide.price)}
            stroke={guide.color}
            strokeWidth={1}
            strokeDasharray={guide.dashed === false ? undefined : '4 3'}
          />
        ))}
        {area === '' ? null : (
          <path className="dsh-invest-session-equity-area" d={area} fill={`url(#${gradientId})`} />
        )}
        {line === '' ? null : (
          <path
            className="dsh-invest-session-equity-line"
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
      <line
        className="dsh-invest-session-equity-axis-line"
        x1={plotLeft}
        x2={plotLeft}
        y1={TOP}
        y2={plotBottom}
      />
      <line
        className="dsh-invest-session-equity-axis-line"
        x1={plotRight}
        x2={plotRight}
        y1={TOP}
        y2={plotBottom}
      />
      {lastPoint === undefined || lastY === undefined ? null : (
        <line
          className="dsh-invest-session-equity-current-line"
          data-testid="session-equity-current-line"
          x1={plotLeft}
          x2={plotRight}
          y1={lastY}
          y2={lastY}
          stroke={color}
          strokeDasharray="3 2"
        />
      )}
      <g data-testid="session-equity-value-axis">
        {tickValues.map((value) => (
          <text
            key={`value-${value}`}
            className="dsh-invest-session-equity-axis-text"
            x={AXIS_INSET}
            y={yOf(value) + 3}
            textAnchor="start"
          >
            {formatAmount(value)}
          </text>
        ))}
      </g>
      {percentBase === undefined ? null : (
        <g data-testid="session-equity-percent-axis">
          {tickValues.map((value) => {
            const text = formatPercent(value);
            if (text === undefined) return null;
            return (
              <text
                key={`percent-${value}`}
                className="dsh-invest-session-equity-axis-text"
                x={width - AXIS_INSET}
                y={yOf(value) + 3}
                textAnchor="end"
              >
                {text}
              </text>
            );
          })}
        </g>
      )}
      <g data-testid="session-equity-time-axis">
        {timeLabels.map(({ time, label }) => (
          <text
            key={time}
            className="dsh-invest-session-equity-axis-text"
            x={xOf(time)}
            y={height - 7}
            textAnchor={time === domain.from ? 'start' : time === domain.to ? 'end' : 'middle'}
          >
            {label}
          </text>
        ))}
      </g>
      {lastPoint === undefined || lastX === undefined || lastY === undefined ? null : (
        <g>
          <circle
            className="dsh-invest-session-equity-dot-halo"
            cx={lastX}
            cy={lastY}
            r={7}
            fill={color}
            opacity={0.16}
          />
          <circle
            className="dsh-invest-session-equity-dot"
            cx={lastX}
            cy={lastY}
            r={2.4}
            fill={color}
          />
          {!hoverAllowed && currentPillY !== undefined ? (
            <g data-testid="session-equity-latest-pill">
              <rect
                className="dsh-invest-session-equity-current-pill"
                x={currentX}
                y={currentPillY}
                width={currentWidth}
                height={PILL_HEIGHT}
                rx={3}
                fill={color}
              />
              <text
                className="dsh-invest-session-equity-current-text"
                x={currentX + currentWidth / 2}
                y={currentPillY + 10.5}
                textAnchor="middle"
              >
                {currentText}
              </text>
            </g>
          ) : null}
        </g>
      )}
      {hoverAllowed ? (
        <>
          <line
            className="dsh-invest-session-equity-crosshair"
            x1={hoverX}
            x2={hoverX}
            y1={TOP}
            y2={plotBottom}
          />
          <line
            className="dsh-invest-session-equity-crosshair-horizontal"
            x1={plotLeft}
            x2={plotRight}
            y1={hoverY}
            y2={hoverY}
          />
          <g data-testid="session-equity-hover">
            <circle
              className="dsh-invest-session-equity-hover-halo"
              cx={hoverX}
              cy={hoverY}
              r={8}
              fill={color}
              opacity={0.16}
            />
            <circle
              className="dsh-invest-session-equity-hover-dot"
              cx={hoverX}
              cy={hoverY}
              r={3.2}
              fill={color}
            />
            <rect
              className="dsh-invest-session-equity-hover-box"
              x={hoverBoxX}
              y={hoverBoxY}
              width={hoverWidth}
              height={HOVER_HEIGHT}
              rx={4}
              fill={color}
            />
            <text
              className="dsh-invest-session-equity-hover-time"
              data-testid="session-equity-hover-time"
              x={hoverBoxX + 8}
              y={hoverBoxY + 12}
            >
              {hoverTime}
            </text>
            <text
              className="dsh-invest-session-equity-hover-value"
              data-testid="session-equity-hover-value"
              x={hoverBoxX + 8}
              y={hoverBoxY + 25}
            >
              {hoverLine}
            </text>
          </g>
        </>
      ) : null}
    </svg>
  );
}
