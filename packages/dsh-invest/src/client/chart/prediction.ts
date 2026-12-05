/**
 * 预测市场的图表预设：概率轴与身份解析。
 *
 * 这里只做纯计算；挂到 Vela 的运行时 feature 由 `vela-controller` 负责。
 *
 * @module dsh-invest/client/chart/prediction
 */

import { parseInstrument } from '../../shared/invest/identity.ts';

/** 一个概率轴刻度。 */
export interface PredictionAxisTick {
  price: number;
  label: string;
  major?: boolean;
}

/** 概率轴 tick 回调收到的窄上下文（与 Vela 的 `PriceAxisTickContext` 结构兼容）。 */
export interface PredictionAxisContext {
  readonly pane: { readonly kind: 'price' | 'study' };
  readonly min: number;
  readonly max: number;
  readonly mode: 'price' | 'percent' | 'indexed';
}

/**
 * 从图表标的取 provider 段。
 * @param symbol - `PROVIDER:TICKER` 形式的标的。
 * @returns 小写 provider；没有 provider 段时为空串。
 */
export function venueOfChartSymbol(symbol: string): string {
  return parseInstrument(symbol)?.venue ?? '';
}

/** 安装概率轴需要的 renderer 面。 */
export interface PredictionAxisRenderer {
  set(
    feature: 'priceAxisTicks',
    value: ((ctx: PredictionAxisContext) => readonly PredictionAxisTick[] | null) | null,
  ): void;
}

/**
 * 安装/撤销概率轴。
 * @param renderer - Vela renderer。
 * @param enabled - 当前标的是否 prediction。
 */
export function setPredictionAxis(renderer: PredictionAxisRenderer, enabled: boolean): void {
  renderer.set('priceAxisTicks', enabled ? predictionAxisTicks : null);
}

/**
 * 预测市场的 0–100% 概率刻度。
 *
 * 只在 price pane、price mode 下接管；返回 `null` 表示沿用 Vela 内置刻度。
 * 轴按可见区间出刻度，但不会越出 0–1 的概率边界。
 * @param ctx - Vela 的轴上下文（只读用到的字段）。
 * @returns 刻度；不适用时为 null。
 */
export function predictionAxisTicks(ctx: PredictionAxisContext): PredictionAxisTick[] | null {
  if (ctx.pane.kind !== 'price' || ctx.mode !== 'price') return null;
  if (!Number.isFinite(ctx.min) || !Number.isFinite(ctx.max)) return null;
  if (ctx.max < 0 || ctx.min > 1) return null;
  const min = Math.max(0, ctx.min);
  const max = Math.min(1, ctx.max);
  if (max <= min) return null;

  const span = max - min;
  const step = span > 0.5 ? 0.25 : span > 0.2 ? 0.1 : span > 0.08 ? 0.05 : 0.02;
  const ticks: PredictionAxisTick[] = [];
  const start = Math.ceil((min - 1e-9) / step) * step;
  for (let value = start; value <= max + 1e-9; value += step) {
    const rounded = Math.round(value * 1e6) / 1e6;
    const price = rounded === 0 ? 0 : rounded;
    if (price < 0 || price > 1) continue;
    ticks.push({
      price,
      label: `${Math.round(price * 100)}%`,
      major: Math.abs(price - 0.5) < 1e-9,
    });
  }
  if (min < 0.5 && max > 0.5 && !ticks.some((tick) => Math.abs(tick.price - 0.5) < 1e-9)) {
    ticks.push({ price: 0.5, label: '50%', major: true });
  }
  return ticks;
}
