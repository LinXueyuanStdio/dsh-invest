/**
 * 收盘价序列 → 内联 SVG 的 data URI(列表行里的迷你走势)。
 *
 * 用 `background-image` 而不是 `<svg>` 元素:列表每行一个,几百个 DOM 节点会让
 * 滚动明显掉帧。低于两个点时返回 undefined(一个点画不出走势)。
 *
 * 画法与自选表的走势列同一套:涨跌按**首尾价**定(不是当日涨跌幅),可选一条
 * 均价线,面积层可以关掉(表格里关,弹窗行里留着)。SVG 走 data URI,读不到
 * CSS 变量,所以配色只能以字面量传进来 —— 由 {@link quoteSparkUri} 按全局涨跌
 * 配色取。
 *
 * @module dsh-invest/client/spark
 */

import type { WatchlistQuote } from '../shared/watchlist.ts';
import { upDownColorsOf } from './color-scheme.ts';

/** 配色:涨/跌两条线。 */
export interface SparkPalette {
  readonly up: string;
  readonly down: string;
}

/** 尺寸与配色。 */
export interface SparkOptions {
  readonly width?: number;
  readonly height?: number;
  readonly palette?: SparkPalette;
  /** 均价线(与 values 同长);缺省不画。 */
  readonly average?: readonly number[];
  /**
   * 横轴:首点距开盘的分钟数与本场连续竞价分钟数。
   *
   * 给了它,盘中只画「开盘到此刻」那一段,右边留白;缺省按点数铺满。
   */
  readonly axis?: { readonly start: number; readonly minutes: number };
  /** 线下面积;缺省画。 */
  readonly area?: boolean;
}

const DEFAULT_PALETTE: SparkPalette = { up: '#16a34a', down: '#dc2626' };

/**
 * 造一张迷你走势图的 data URI。
 * @param values - 收盘价(按时间升序)。
 * @param up - 是否按涨(向上)配色。
 * @param options - 宽高、配色、均价线与面积层。
 * @returns `url("data:image/svg+xml,…")`;数据不足时 undefined。
 */
export function sparkDataUri(
  values: readonly number[] | undefined,
  up: boolean,
  options: SparkOptions = {},
): string | undefined {
  const width = options.width ?? 120;
  const height = options.height ?? 26;
  if (values === undefined || values.length < 2) return undefined;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!Number.isFinite(value)) return undefined;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const average = options.average === undefined || options.average.length !== values.length
    ? undefined
    : options.average;
  if (average !== undefined) {
    for (const value of average) {
      if (!Number.isFinite(value)) continue;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  const span = max - min || 1;
  const axis = options.axis !== undefined && options.axis.minutes > 1 ? options.axis : undefined;
  /*
   * 有横轴时 x 由「第几分钟 / 本场分钟数」定,盘中右边自然留白;没有就按点数铺满。
   * 分母用 minutes-1,全天最后一根才落在右边缘,而不是差 1 分钟。
   */
  const xOf = (index: number): number => {
    if (axis === undefined) return (index / (values.length - 1)) * width;
    const ratio = (axis.start + index) / (axis.minutes - 1);
    return Math.min(1, Math.max(0, ratio)) * width;
  };
  const points = values.map((value, index) => {
    const x = xOf(index);
    const y = height - ((value - min) / span) * height;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  const palette = options.palette ?? DEFAULT_PALETTE;
  const color = up ? palette.up : palette.down;
  const last = points.split(' ').at(-1) ?? `0,${height}`;
  const [lastX, lastY] = last.split(',');
  const averagePoints = average === undefined
    ? undefined
    : average.map((value, index) => {
      const x = xOf(index);
      const y = height - ((value - min) / span) * height;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(' ');
  const area = options.area === false
    ? ''
    : '<polygon points="0,' + height + ' ' + points + ' ' + lastX + ',' + height + '" fill="' + color + '" fill-opacity="0.12"/>';
  const averageLine = averagePoints === undefined
    ? ''
    : '<polyline points="' + averagePoints + '" fill="none" stroke="' + color
      + '" stroke-opacity="0.5" stroke-width="1" stroke-dasharray="3 3" stroke-linecap="round" stroke-linejoin="round"/>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
    + '" viewBox="0 0 ' + width + ' ' + height + '">' + area + '<polyline points="' + points
    + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
    + averageLine
    + '<circle cx="' + lastX + '" cy="' + lastY + '" r="1.6" fill="' + color + '"/></svg>';
  return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
}

/** 一条报价的走势图宽度(与 `.dsh-invest-watchlist-add-spark` 的盒子一致)。 */
const QUOTE_SPARK_WIDTH = 96;

/**
 * 一条报价的迷你走势:与自选表的走势列同一套画法。
 *
 * 涨跌按分时首尾价定(报价的 `pct` 是相对前收的,两者在跳空开盘时会打架);
 * 配色跟随全局涨跌配色,所以 Intl 部署里不会出现「红色上涨的单元格 + 绿色上涨的
 * 走势」。均价线只在宿主给得出时画(1 分钟线那条路径);横轴来自报价的
 * `sparkAxis`,盘中只占「开盘到此刻」那一段。
 *
 * @param quote - 带 `spark` / `sparkAverage` / `sparkAxis` 的报价。
 * @param options - 宽高;缺省 96×26。
 * @returns data URI;没有分时或点数不足时 undefined。
 */
export function quoteSparkUri(
  quote: Pick<WatchlistQuote, 'spark' | 'sparkAverage' | 'sparkAxis'> | undefined,
  options: { readonly width?: number; readonly height?: number } = {},
): string | undefined {
  const values = quote?.spark;
  if (values === undefined || values.length < 2) return undefined;
  const up = (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
  return sparkDataUri(values, up, {
    width: options.width ?? QUOTE_SPARK_WIDTH,
    height: options.height ?? 26,
    palette: upDownColorsOf(),
    area: false,
    ...(quote?.sparkAverage === undefined ? {} : { average: quote.sparkAverage }),
    ...(quote?.sparkAxis === undefined ? {} : { axis: quote.sparkAxis }),
  });
}
