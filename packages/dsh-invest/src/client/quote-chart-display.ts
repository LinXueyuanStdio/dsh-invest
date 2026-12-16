/**
 * hover 小图的显示聚合。
 *
 * Vela 的视口最小 bar 间距是 0.5px，会话面板里的卡宽放不下 24h / 1m 的 1440 根；
 * 只设 `visibleRange` 会在 Vela 内部被夹回最近一段，图与卡片高低价就对不上。这里
 * 保持取数周期不变，把同一段原始 K 线按整数倍周期合成更少、更粗的显示 bar，让
 * 完整窗口都落在视口里。
 *
 * @module dsh-invest/client/quote-chart-display
 */

import type { OHLCV } from '@luxalgo/vela';
import { timeframeMsOf } from '../shared/timeframe.ts';
import type { QuoteChartPlan } from './quote-chart-plan.ts';

/**
 * 目标显示根数。卡内绘图区约 150px，0.5px 最小间距约能放 290 根；留出主题/语言
 * 导致的轴宽差异，取 240。
 */
export const QUOTE_HOVER_DISPLAY_BARS = 240;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** 显示周期。Vela 把裸数字当分钟数。 */
export interface QuoteHoverDisplay {
  readonly bars: OHLCV[];
  readonly timeframe: string;
  readonly intervalMs: number;
  readonly origin: number;
}

function velaTimeframeOfMs(ms: number): string {
  if (ms >= DAY_MS && ms % DAY_MS === 0) {
    const days = ms / DAY_MS;
    return days === 1 ? 'D' : `${days}D`;
  }
  if (ms >= HOUR_MS && ms % HOUR_MS === 0) return `${ms / HOUR_MS}h`;
  return String(Math.max(1, Math.round(ms / MINUTE_MS)));
}

/**
 * 按固定起点合成 OHLCV；合成 bar 的时间是桶起点，高/低取桶内极值。
 * @param bars - 升序原始 bar。
 * @param intervalMs - 显示周期毫秒。
 * @param origin - 桶起点（与显示区间对齐）。
 * @returns 升序、按桶合并的 bar。
 */
export function aggregateBars(bars: readonly OHLCV[], intervalMs: number, origin: number): OHLCV[] {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return bars.map((bar) => ({ ...bar }));
  }
  const buckets = new Map<number, OHLCV>();
  for (const bar of bars) {
    const bucketTime = origin + Math.floor((bar.time - origin) / intervalMs) * intervalMs;
    const current = buckets.get(bucketTime);
    if (current === undefined) {
      buckets.set(bucketTime, { ...bar, time: bucketTime, volume: bar.volume ?? 0 });
      continue;
    }
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    current.volume = (current.volume ?? 0) + (bar.volume ?? 0);
  }
  return [...buckets.values()].sort((left, right) => left.time - right.time);
}

/**
 * 给 hover 小图选显示周期并聚合。
 * @param bars - 已按计划窗口裁好的原始 bar。
 * @param plan - 取数计划；其 `timeframe` 仍是原始取数周期。
 * @returns 显示 bar、显示周期与桶起点。
 */
export function quoteHoverDisplayOf(
  bars: readonly OHLCV[],
  plan: QuoteChartPlan,
): QuoteHoverDisplay {
  const sourceMs = timeframeMsOf(plan.timeframe);
  const first = bars[0];
  const origin = plan.from ?? first?.time ?? 0;
  if (sourceMs === undefined || bars.length <= QUOTE_HOVER_DISPLAY_BARS) {
    return {
      bars: bars.map((bar) => ({ ...bar })),
      timeframe: plan.timeframe,
      intervalMs: sourceMs ?? MINUTE_MS,
      origin,
    };
  }
  const multiplier = Math.ceil(bars.length / QUOTE_HOVER_DISPLAY_BARS);
  const intervalMs = sourceMs * multiplier;
  return {
    bars: aggregateBars(bars, intervalMs, origin),
    timeframe: velaTimeframeOfMs(intervalMs),
    intervalMs,
    origin,
  };
}
