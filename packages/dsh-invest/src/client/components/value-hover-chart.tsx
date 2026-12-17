/**
 * 权益 / 持仓标记这类单值序列的只读走势图。
 *
 * 版式与标的详情的 hover K 线共用一组稿：左值轴、右涨跌轴、参考线、
 * 当前价标签与时间轴；当前价标签放在左侧，避开最右边的最新走势。
 * @module dsh-invest/client/components/value-hover-chart
 */

import { useId, type ReactElement } from 'react';

export interface ValueHoverPoint {
  readonly at: number;
  readonly value: number;
}

export interface ValueHoverChartLabels {
  readonly loading: string;
  readonly empty: string;
  readonly error: string;
}

export interface ValueHoverChartProps {
  readonly points: readonly ValueHoverPoint[];
  readonly locale: 'zh' | 'en';
  readonly labels: ValueHoverChartLabels;
  readonly formatValue: (value: number | undefined) => string;
  readonly status?: 'ready' | 'loading' | 'empty' | 'error';
}

const VIEW_WIDTH = 212;
const VIEW_HEIGHT = 156;
const LEFT = 46;
const RIGHT = 40;
const TOP = 8;
const BOTTOM = 24;

function timeText(at: number, locale: 'zh' | 'en', span: number): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', span >= 86_400_000
    ? { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' }).format(at);
}

function estimateWidth(text: string): number {
  return text.length * 5.2;
}

export function ValueHoverChart(props: ValueHoverChartProps): ReactElement {
  const gradientId = `dsh-invest-value-${useId().replace(/[^\w-]/g, '')}`;
  const status = props.status ?? (props.points.length === 0 ? 'empty' : 'ready');
  if (status !== 'ready' || props.points.length === 0) {
    const text = status === 'loading' ? props.labels.loading : status === 'error' ? props.labels.error : props.labels.empty;
    return (
      <div className="dsh-invest-value-chart-state" role="status">{text}</div>
    );
  }
  const values = props.points.map((point) => point.value);
  const first = props.points[0]!;
  const last = props.points[props.points.length - 1]!;
  const current = last.value;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * 0.08, Math.abs(max) * 0.002, 0.0001);
  const low = min - pad;
  const high = max + pad;
  const plotWidth = VIEW_WIDTH - LEFT - RIGHT;
  const plotHeight = VIEW_HEIGHT - TOP - BOTTOM;
  const span = high - low;
  const timeSpan = last.at - first.at;
  const xOf = (at: number): number => timeSpan <= 0
    ? LEFT + plotWidth / 2
    : LEFT + ((at - first.at) / timeSpan) * plotWidth;
  const yOf = (value: number): number => TOP + (1 - (value - low) / span) * plotHeight;
  const line = props.points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xOf(point.at).toFixed(2)} ${yOf(point.value).toFixed(2)}`).join(' ');
  const plotBottom = TOP + plotHeight;
  const area = `${line} L ${xOf(last.at).toFixed(2)} ${plotBottom.toFixed(2)} L ${xOf(first.at).toFixed(2)} ${plotBottom.toFixed(2)} Z`;
  const up = last.value >= first.value;
  const color = up ? 'var(--dsh-invest-up, #f6465d)' : 'var(--dsh-invest-down, #0ecb81)';
  const ticks = [high, (high + low) / 2, low];
  const labels = ticks.map((value) => ({ value, label: props.formatValue(value) }));
  const pctOf = (value: number): number => first.value === 0 ? 0 : ((value - first.value) / Math.abs(first.value)) * 100;
  const currentLabel = props.formatValue(current);
  const currentPillWidth = Math.max(30, estimateWidth(currentLabel) + 10);
  const currentPillX = Math.max(LEFT + 6, Math.min(LEFT + currentPillWidth + 6, VIEW_WIDTH - currentPillWidth - 4));
  const currentY = yOf(current);
  const startY = yOf(first.value);
  const startLabel = timeText(first.at, props.locale, timeSpan);
  const endLabel = timeText(last.at, props.locale, timeSpan);
  return (
    <svg
      className="dsh-invest-quote-hover-svg"
      data-testid="value-hover-chart"
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      role="img"
      aria-label={props.formatValue(current)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {labels.map((tick) => (
        <g key={tick.value}>
          <line
            className="dsh-invest-quote-hover-grid"
            x1={LEFT}
            x2={VIEW_WIDTH - RIGHT}
            y1={yOf(tick.value)}
            y2={yOf(tick.value)}
          />
          <text
            className="dsh-invest-quote-hover-axis-text"
            x={0}
            y={yOf(tick.value) + 3}
            textAnchor="start"
          >
            {tick.label}
          </text>
          <text
            className="dsh-invest-quote-hover-axis-text"
            x={VIEW_WIDTH - 2}
            y={yOf(tick.value) + 3}
            textAnchor="end"
          >
            {`${pctOf(tick.value) >= 0 ? '+' : ''}${pctOf(tick.value).toFixed(2)}%`}
          </text>
        </g>
      ))}
      <line
        className="dsh-invest-quote-hover-reference"
        x1={LEFT}
        x2={VIEW_WIDTH - RIGHT}
        y1={startY}
        y2={startY}
      />
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <line
        className="dsh-invest-quote-hover-reference"
        x1={LEFT}
        x2={VIEW_WIDTH - RIGHT}
        y1={currentY}
        y2={currentY}
        stroke={color}
        strokeDasharray="3 2"
      />
      <circle cx={xOf(last.at)} cy={currentY} r="2.2" fill={color} />
      <g data-testid="value-hover-current-pill">
        <rect x={currentPillX} y={currentY - 7} width={currentPillWidth} height="14" rx="2" fill={color} />
        <text
          className="dsh-invest-quote-hover-pill-text"
          x={currentPillX + currentPillWidth / 2}
          y={currentY + 3}
          textAnchor="middle"
        >
          {currentLabel}
        </text>
      </g>
      <text className="dsh-invest-quote-hover-date-text" x={LEFT} y={VIEW_HEIGHT - 6} textAnchor="start">
        {startLabel}
      </text>
      {startLabel === endLabel ? null : (
        <text className="dsh-invest-quote-hover-date-text" x={VIEW_WIDTH - RIGHT} y={VIEW_HEIGHT - 6} textAnchor="end">
          {endLabel}
        </text>
      )}
    </svg>
  );
}
