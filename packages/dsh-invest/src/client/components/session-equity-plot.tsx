/**
 * 账户市值曲线的只读 SVG。
 *
 * 版式沿用现有的 hover 走势图：值轴在绘图区内、横轴在底边、当前点带圆点，
 * 参考线虚线横穿；交互（缩放、拖动、十字线）由外层卡片持有，这里只画。
 *
 * @module dsh-invest/client/components/session-equity-plot
 */

import { useId, type ReactElement } from 'react';
import { priceScaleOf } from '../quote-hover-chart-model.ts';
import {
  equityTimeTicks,
  type EquityChartPoint,
  type EquityGuide,
  type EquityTimeDomain,
} from '../chart/equity-chart.ts';
import { formatMoney } from '../trading-format.ts';

/** 绘图区的上下留白；左右刻度叠在绘图区里，跟现有 hover 图一致。 */
const TOP = 10;
const BOTTOM = 24;
const AXIS_INSET = 4;
const LINE_COLOR = '#4c8dff';

/** 曲线入参。 */
export interface SessionEquityPlotProps {
  /** 已按时间升序的权益点（包含视口外的相邻点，用于把线连到边缘）。 */
  readonly points: readonly EquityChartPoint[];
  readonly domain: EquityTimeDomain;
  readonly guides: readonly EquityGuide[];
  readonly width: number;
  readonly height: number;
  readonly locale: 'zh' | 'en';
  /** 当前悬停点在 `points` 里的下标。 */
  readonly hoverIndex?: number;
  /** 无障碍名称。 */
  readonly label: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function estimateWidth(text: string): number {
  return text.length * 5.4 + 12;
}

/**
 * 账户市值曲线。
 * @param props - 数据、视口与尺寸。
 * @returns SVG 节点。
 */
export function SessionEquityPlot(props: SessionEquityPlotProps): ReactElement {
  const { points, domain, guides, width, height, locale, hoverIndex, label } = props;
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const gradientId = `dsh-invest-session-equity-area-${id}`;
  const clipId = `dsh-invest-session-equity-clip-${id}`;
  const plotHeight = Math.max(24, height - TOP - BOTTOM);
  const plotBottom = TOP + plotHeight;
  const span = domain.to - domain.from;
  const xOf = (time: number): number => span > 0 ? ((time - domain.from) / span) * width : width / 2;

  const inDomain = points.filter((point) => point.at >= domain.from && point.at <= domain.to);
  const basis = inDomain.length > 0 ? inDomain : points;
  const values: number[] = basis.map((point) => point.equity);
  for (const guide of guides) if (Number.isFinite(guide.price)) values.push(guide.price);
  const min = values.length > 0 ? Math.min(...values) : 0;
  const max = values.length > 0 ? Math.max(...values) : 1;
  const range = max - min;
  const pad = range > 0 ? range * 0.08 : Math.max(Math.abs(max), 1) * 0.01;
  const targetTicks = clamp(Math.round(plotHeight / 34), 2, 5);
  const scale = priceScaleOf(min - pad, max + pad, targetTicks);
  const scaleSpan = scale.max - scale.min || 1;
  const yOf = (value: number): number => plotBottom - ((value - scale.min) / scaleSpan) * plotHeight;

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

  const lastPoint = inDomain[inDomain.length - 1];
  const hovered = hoverIndex === undefined ? undefined : points[hoverIndex];
  const hoverAllowed = hovered !== undefined
    && hovered.at >= domain.from && hovered.at <= domain.to
    && Number.isFinite(hovered.equity);
  const hoverX = hoverAllowed ? xOf(hovered.at) : 0;
  const hoverY = hoverAllowed ? yOf(hovered.equity) : 0;
  const hoverText = hoverAllowed ? formatMoney(hovered.equity) : '';
  const hoverWidth = estimateWidth(hoverText);
  const hoverPillX = clamp(hoverX - hoverWidth / 2, 3, Math.max(3, width - hoverWidth - 3));
  const hoverPillY = clamp(hoverY - 24, TOP, Math.max(TOP, plotBottom - 16));

  return (
    <svg
      className="dsh-invest-session-equity-svg"
      data-testid="session-equity-svg"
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
          <stop offset="0%" stopColor={LINE_COLOR} stopOpacity="0.2" />
          <stop offset="100%" stopColor={LINE_COLOR} stopOpacity="0" />
        </linearGradient>
      </defs>
      {scale.ticks.map((value) => (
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
            stroke={LINE_COLOR}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
      {scale.ticks.map((value) => (
        <text
          key={`value-${value}`}
          className="dsh-invest-session-equity-axis-text"
          x={AXIS_INSET}
          y={yOf(value) + 3}
          textAnchor="start"
        >
          {formatMoney(value)}
        </text>
      ))}
      {timeTicks.map((tick) => {
        const x = xOf(tick.time);
        const anchor = x < 24 ? 'start' : x > width - 24 ? 'end' : 'middle';
        return (
          <text
            key={`time-${tick.time}`}
            className="dsh-invest-session-equity-axis-text"
            x={clamp(x, 2, Math.max(2, width - 2))}
            y={height - 7}
            textAnchor={anchor}
          >
            {tick.label}
          </text>
        );
      })}
      {lastPoint === undefined ? null : (
        <circle
          className="dsh-invest-session-equity-dot"
          cx={xOf(lastPoint.at)}
          cy={yOf(lastPoint.equity)}
          r={2.4}
          fill={LINE_COLOR}
        />
      )}
      {hoverAllowed ? (
        <line
          className="dsh-invest-session-equity-crosshair"
          x1={hoverX}
          x2={hoverX}
          y1={TOP}
          y2={plotBottom}
        />
      ) : null}
      {hoverAllowed ? (
        <g data-testid="session-equity-hover">
          <circle
            className="dsh-invest-session-equity-hover-dot"
            cx={hoverX}
            cy={hoverY}
            r={3}
            fill={LINE_COLOR}
          />
          <rect
            className="dsh-invest-session-equity-hover-pill"
            x={hoverPillX}
            y={hoverPillY}
            width={hoverWidth}
            height={16}
            rx={3}
            fill={LINE_COLOR}
          />
          <text
            className="dsh-invest-session-equity-hover-text"
            x={hoverPillX + hoverWidth / 2}
            y={hoverPillY + 11}
            textAnchor="middle"
          >
            {hoverText}
          </text>
        </g>
      ) : null}
    </svg>
  );
}
