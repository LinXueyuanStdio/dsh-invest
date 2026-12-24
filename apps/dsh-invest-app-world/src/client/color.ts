/**
 * 地球与图例的色阶。两套语义色直接来自宿主涨跌配色，切换不用重载。
 */

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const LEVEL_MID = '#2d4356';
const CHANGE_MID = '#31424e';

export interface UpDownColors {
  readonly up: string;
  readonly down: string;
}

/** 解析 `#rrggbb`；解析不了返回中性灰。 */
export function hexRgb(value: string): readonly [number, number, number] {
  const match = HEX.exec(value.trim());
  if (match === null) return [106, 120, 134];
  return [Number.parseInt(match[1]!, 16), Number.parseInt(match[2]!, 16), Number.parseInt(match[3]!, 16)];
}

/** 两个十六进制颜色的线性混合。 */
export function mixHex(left: string, right: string, weight: number): string {
  const t = Math.min(1, Math.max(0, weight));
  const [r1, g1, b1] = hexRgb(left);
  const [r2, g2, b2] = hexRgb(right);
  const channel = (a: number, b: number): string => Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
  return `#${channel(r1, r2)}${channel(g1, g2)}${channel(b1, b2)}`;
}

/** 带透明度的 rgba。 */
export function rgba(value: string, alpha: number): string {
  const [r, g, b] = hexRgb(value);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

/** 水平的 0..1 位置映射为「低值 / 高值」颜色（不是好坏）。 */
export function levelColor(fraction: number, colors: UpDownColors): string {
  const t = Math.min(1, Math.max(0, fraction));
  const target = t < 0.5 ? colors.down : colors.up;
  const strength = Math.pow(Math.abs(t - 0.5) * 2, 0.86) * 0.94;
  return mixHex(LEVEL_MID, target, strength);
}

/** 变化值 −1..1 映射到「跌 / 平 / 涨」的语义色。 */
export function changeColor(fraction: number, colors: UpDownColors): string {
  const t = Math.min(1, Math.max(-1, fraction));
  if (Math.abs(t) < 0.015) return CHANGE_MID;
  return mixHex(CHANGE_MID, t > 0 ? colors.up : colors.down, Math.pow(Math.abs(t), 0.86) * 0.96);
}

/** 图例的三个色点（左低值、中、右高值）。 */
export function levelScaleStops(
  colors: UpDownColors,
  better: 'high' | 'low' | 'neutral',
): readonly [string, string, string] {
  return better === 'low'
    ? [levelColor(1, colors), levelColor(0.5, colors), levelColor(0, colors)]
    : [levelColor(0, colors), levelColor(0.5, colors), levelColor(1, colors)];
}

/** 变化图例的三个色点（左跌、中平、右涨）。 */
export function changeScaleStops(colors: UpDownColors): readonly [string, string, string] {
  return [changeColor(-1, colors), CHANGE_MID, changeColor(1, colors)];
}

export const NO_DATA_FILL = '#1d2c3b';
