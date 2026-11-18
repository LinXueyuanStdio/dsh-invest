/**
 * 一条分时线：最新价实线、均价虚线、昨收基线。
 *
 * 没有坐标轴与刻度：它是「一眼看形状」的微型图，精确数值在标题行与指数卡里。
 * 用 `preserveAspectRatio="none"` 拉伸到容器宽度，`vectorEffect` 保证线宽不被拉粗。
 *
 * @module dsh-invest-market/client/components/sparkline
 */

import type { ReactElement } from 'react';

/** 微型分时。 */
export interface SparklineProps {
  /** 最新价序列（按时间升序）。 */
  readonly points: readonly number[];
  /** 均价序列；长度与 `points` 相同。 */
  readonly averages?: readonly number[];
  /** 昨收；画一条虚线基线。 */
  readonly baseline?: number;
  /** 无障碍名称。 */
  readonly label: string;
  /** 价格线方向（最后价 vs 昨收）。 */
  readonly tone: 'up' | 'down' | 'flat';
}

/** 画布尺寸（viewBox；实际宽度由 CSS 决定）。 */
const WIDTH = 240;
const HEIGHT = 56;
const PAD = 4;

/**
 * 把数值映射成 `x,y` 折线点。
 * @param values - 数值。
 * @param min - 下界。
 * @param max - 上界。
 * @returns SVG `points` 属性值。
 */
function pathOf(values: readonly number[], min: number, max: number): string {
  const span = max - min;
  return values.map((value, index) => {
    const x = values.length <= 1 ? WIDTH / 2 : PAD + (index / (values.length - 1)) * (WIDTH - PAD * 2);
    const ratio = span <= 0 ? 0.5 : (value - min) / span;
    const y = HEIGHT - PAD - ratio * (HEIGHT - PAD * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

/**
 * 分时缩略图。
 * @param props - 序列与基线。
 * @returns SVG。
 */
export function Sparkline(props: SparklineProps): ReactElement {
  const { points, averages, baseline, label, tone } = props;
  if (points.length < 2) {
    return <div className="dsh-invest-market-chart-empty" aria-hidden="true" />;
  }
  const values = [
    ...points,
    ...(averages ?? []),
    ...(baseline === undefined || !Number.isFinite(baseline) ? [] : [baseline]),
  ];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return <div className="dsh-invest-market-chart-empty" aria-hidden="true" />;
  }
  if (max - min < 1e-9) {
    min -= 1;
    max += 1;
  }
  const baselineY = baseline === undefined || !Number.isFinite(baseline)
    ? undefined
    : HEIGHT - PAD - ((baseline - min) / (max - min)) * (HEIGHT - PAD * 2);

  return (
    <svg
      className={`dsh-invest-market-chart is-${tone}`}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      {baselineY === undefined ? null : (
        <line
          className="dsh-invest-market-chart-baseline"
          x1={PAD}
          x2={WIDTH - PAD}
          y1={baselineY}
          y2={baselineY}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {averages !== undefined && averages.length >= 2 ? (
        <polyline
          className="dsh-invest-market-chart-average"
          points={pathOf(averages, min, max)}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      <polyline
        className="dsh-invest-market-chart-price"
        points={pathOf(points, min, max)}
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
