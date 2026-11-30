/**
 * 收盘价序列 → 内联 SVG 的 data URI(列表行里的迷你走势)。
 *
 * 用 `background-image` 而不是 `<svg>` 元素:列表每行一个,几百个 DOM 节点会让
 * 滚动明显掉帧。低于两个点时返回 undefined(一个点画不出走势)。
 *
 * @module dsh-invest/client/spark
 */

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
}

const DEFAULT_PALETTE: SparkPalette = { up: '#16a34a', down: '#dc2626' };

/**
 * 造一张迷你走势图的 data URI。
 * @param values - 收盘价(按时间升序)。
 * @param up - 是否按涨(向上)配色。
 * @param options - 宽高与配色。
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
  const span = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / span) * height;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  const palette = options.palette ?? DEFAULT_PALETTE;
  const color = up ? palette.up : palette.down;
  const last = points.split(' ').at(-1) ?? `0,${height}`;
  const [lastX, lastY] = last.split(',');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
    + '" viewBox="0 0 ' + width + ' ' + height + '"><polygon points="0,' + height + ' ' + points + ' ' + width + ',' + height
    + '" fill="' + color + '" fill-opacity="0.12"/><polyline points="' + points
    + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<circle cx="' + lastX + '" cy="' + lastY + '" r="1.6" fill="' + color + '"/></svg>';
  return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
}
