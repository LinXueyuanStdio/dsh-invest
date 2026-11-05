/**
 * 从 Vela 当前图读涨/跌颜色。
 *
 * 面板不写死「红涨绿跌」：用户可能在图表设置里把 candle 颜色对调，也可能换主题。
 * 读不到时退回 Vela 的默认语义色（绿涨红跌），绝不让读色失败把面板打挂。
 *
 * @module dsh-invest/client/detail-vela-colors
 */

/** 只取用到的 Vela 面（结构类型，不 import Vela）。 */
export interface DetailColorChart {
  readonly renderer?: {
    get(feature: string): unknown;
    getConfig?(): unknown;
    onConfigChanged?(cb: () => void): (() => void) | void;
  };
  on?(event: 'theme:changed', handler: () => void): (() => void) | void;
}

/** Vela 默认：绿涨红跌。 */
export const DETAIL_DEFAULT_UP = '#0ecb81';
export const DETAIL_DEFAULT_DOWN = '#f6465d';

/** 一个字符串颜色。 */
function colorOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 从 renderer 或配置里取一个颜色。 */
function readColor(chart: DetailColorChart, feature: 'upColor' | 'downColor'): string | undefined {
  try {
    const direct = colorOf(chart.renderer?.get(feature));
    if (direct !== undefined) return direct;
  } catch {
    // 渲染器不支持/抛错 → 继续看 config。
  }
  try {
    const config = chart.renderer?.getConfig?.();
    if (typeof config === 'object' && config !== null) {
      const candles = (config as Record<string, unknown>)['candles'];
      if (typeof candles === 'object' && candles !== null) {
        const value = colorOf((candles as Record<string, unknown>)[feature]);
        if (value !== undefined) return value;
      }
      const bars = (config as Record<string, unknown>)['bars'];
      if (typeof bars === 'object' && bars !== null) {
        const value = colorOf((bars as Record<string, unknown>)[feature]);
        if (value !== undefined) return value;
      }
    }
  } catch {
    // 没有 rich config → 默认。
  }
  return undefined;
}

/** 读当前 up/down。 */
export function resolveDetailColors(chart: DetailColorChart | undefined): { up: string; down: string } {
  if (chart === undefined) return { up: DETAIL_DEFAULT_UP, down: DETAIL_DEFAULT_DOWN };
  return {
    up: readColor(chart, 'upColor') ?? DETAIL_DEFAULT_UP,
    down: readColor(chart, 'downColor') ?? DETAIL_DEFAULT_DOWN,
  };
}

/** 订阅设置/主题变化；返回退订。 */
export function subscribeDetailColors(chart: DetailColorChart | undefined, cb: () => void): () => void {
  if (chart === undefined) return () => { /* 没有图就没有订阅 */ };
  const offs: Array<() => void> = [];
  try {
    const off = chart.renderer?.onConfigChanged?.(cb);
    if (typeof off === 'function') offs.push(off);
  } catch {
    // 订阅失败只影响实时跟随，不影响首帧颜色。
  }
  try {
    const off = chart.on?.('theme:changed', cb);
    if (typeof off === 'function') offs.push(off);
  } catch {
    // 同上。
  }
  return () => { for (const off of offs) off(); };
}
