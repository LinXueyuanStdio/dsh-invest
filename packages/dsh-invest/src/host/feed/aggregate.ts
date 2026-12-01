/**
 * 日线 → 周线 / 月线的本地聚合。
 *
 * 湖的驱动只归档日线；图表切到周/月时，本地能回答的就是日线。没有这一步，
 * 上游一断，本地历史再全也画不出来。
 *
 * 桶的时间取周期起点的 `00:00 UTC`（ISO 周 → 周一，自然月 → 1 日），不是桶内
 * 第一个交易日。open/close 取桶内首尾，high/low 取极值，volume/成交额求和；
 * 缺成交量的桶不补 0。
 *
 * @module dsh-invest/host/feed/aggregate
 */

import type { FeedBar } from './index.ts';

/** 能由日线聚合出来的周期。 */
export type AggregateTimeframe = 'W' | 'M';

/** 一天。日线时间戳都是 UTC 零点，按整天相减不会漂。 */
const DAY_MS = 86_400_000;

/**
 * 周期起点。
 * @param time - 交易日（UTC 零点）。
 * @param timeframe - 周或月。
 * @returns 该周期的起点（UTC 零点）。
 */
export function bucketStartOf(time: number, timeframe: AggregateTimeframe): number {
  if (timeframe === 'M') {
    const date = new Date(time);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  }
  // ISO 周从周一开始:getUTCDay() 的 0 是周日。
  const daysSinceMonday = (new Date(time).getUTCDay() + 6) % 7;
  return time - daysSinceMonday * DAY_MS;
}

/**
 * 一根 K 线覆盖区间的右端（开区间）。
 * @param time - 周期起点（UTC 零点）。
 * @param timeframe - 周或月。
 * @returns 下一个周期的起点。
 */
export function bucketEndOf(time: number, timeframe: AggregateTimeframe): number {
  if (timeframe === 'W') return time + 7 * DAY_MS;
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/**
 * 把日线聚合成周线 / 月线。
 *
 * 输入乱序也接受（先按时间排序再切桶）；空输入返回空数组。
 * @param bars - 日线。
 * @param timeframe - 周或月。
 * @returns 按时间升序的聚合 K 线。
 */
export function aggregateBars(bars: readonly FeedBar[], timeframe: AggregateTimeframe): FeedBar[] {
  const out: FeedBar[] = [];
  for (const bar of [...bars].sort((left, right) => left.time - right.time)) {
    const time = bucketStartOf(bar.time, timeframe);
    const last = out[out.length - 1];
    if (last === undefined || last.time !== time) {
      out.push({
        time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        ...(bar.volume === undefined ? {} : { volume: bar.volume }),
        ...(bar.quoteVolume === undefined ? {} : { quoteVolume: bar.quoteVolume }),
      });
      continue;
    }
    last.high = Math.max(last.high, bar.high);
    last.low = Math.min(last.low, bar.low);
    last.close = bar.close;
    if (bar.volume !== undefined) last.volume = (last.volume ?? 0) + bar.volume;
    if (bar.quoteVolume !== undefined) last.quoteVolume = (last.quoteVolume ?? 0) + bar.quoteVolume;
  }
  return out;
}

/**
 * 聚合后按窗口裁剪。
 *
 * 用**重叠**而不是「起点落在窗口内」：月线起点是 1 日，调用方从 10-20 起读时，
 * 10 月那根仍然覆盖这个窗口。再留最后 `limit` 根，保证正在形成的那根在结果里。
 * @param bars - 已按时间升序的聚合 K 线。
 * @param timeframe - 周或月。
 * @param from - 窗口起点（闭）。
 * @param to - 窗口终点（闭）。
 * @param limit - 最多返回几根。
 * @returns 窗口内的副本。
 */
export function selectAggregatedWindow(
  bars: readonly FeedBar[],
  timeframe: AggregateTimeframe,
  from: number,
  to: number,
  limit: number,
): FeedBar[] {
  const inside = bars.filter((bar) => bar.time <= to && bucketEndOf(bar.time, timeframe) > from);
  const capped = inside.length > limit ? inside.slice(inside.length - limit) : inside;
  return capped.map((bar) => ({ ...bar }));
}
