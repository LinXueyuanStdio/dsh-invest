import { useId } from 'react';
import type { SeriesPoint } from '../../shared/contracts.ts';

export interface SparklineProps {
  readonly points: readonly SeriesPoint[];
  readonly width?: number;
  readonly height?: number;
  readonly color?: string;
  readonly className?: string;
}

/** 一条没有坐标轴的年度折线；空序列是一个短横。 */
export function Sparkline({
  points,
  width = 88,
  height = 26,
  color = 'currentColor',
  className,
}: SparklineProps) {
  const gradientId = useId();
  if (points.length === 0) {
    return <span className={className === undefined ? 'dsh-invest-world-spark-empty' : className} aria-hidden="true">—</span>;
  }
  const pad = 2;
  const values = points.map((one) => one.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const step = points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;
  const coordinates = points.map((point, index) => ({
    x: pad + index * step,
    y: pad + (1 - (point.value - low) / span) * (height - pad * 2),
  }));
  const line = coordinates.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  const area = first !== undefined && last !== undefined
    ? `${line} L${last.x.toFixed(2)} ${height} L${first.x.toFixed(2)} ${height} Z`
    : '';
  return (
    <svg
      className={className === undefined ? 'dsh-invest-world-spark' : `dsh-invest-world-spark ${className}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} stroke="none" />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {coordinates.length === 1 ? <circle cx={coordinates[0]!.x} cy={coordinates[0]!.y} r="1.5" fill={color} /> : null}
    </svg>
  );
}
