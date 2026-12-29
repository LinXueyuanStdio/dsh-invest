/**
 * 分时的纯函数：分钟点、VWAP、会话时间轴、昨收中轴、事实条、缓存键。
 *
 * 1 分钟 bar 由宿主提供（历史 + 后端落盘），这里只做**展示用**的纯换算；
 * 不聚合 tick、不写任何存储。
 *
 * @module dsh-invest/shared/invest/intraday
 */

import type { VenueClock } from '../venue-clock.ts';
import { openWindows, recentSessions } from '../venue-session.ts';
import { timeframeMsOf } from '../timeframe.ts';
import { instrumentRefKey, type ContractSpec, type MarketFamily } from './identity.ts';

/**
 * 分时的 Vela `priceStyle`；模式就是「这个画法 + 1 分钟周期」。
 *
 * 顶栏与宿主动作都靠它识别「当前是不是分时」,所以放在双半共享层而不是只留在客户端。
 */
export const INTRADAY_PRICE_STYLE = 'dsh-intraday';

/** 5 日分时的 Vela `priceStyle`：优先用 5 分钟周期，横轴拼最近 5 个交易日。 */
export const INTRADAY_5D_PRICE_STYLE = 'dsh-intraday-5d';

/** 5 日分时覆盖的交易日数。 */
export const INTRADAY_5D_SESSIONS = 5;

/** 5 日分时优先使用的周期（Vela 写法）；源没有 5m 时才退回 1m。 */
export const INTRADAY_5D_TIMEFRAME = '5';

/** 5 日分时实际使用的周期。 */
export function intraday5DayTimeframeOf(supported: readonly string[] | undefined): string {
  return supported === undefined || supported.includes(INTRADAY_5D_TIMEFRAME) ? INTRADAY_5D_TIMEFRAME : '1';
}

/** 是否任一分时画法。 */
export function isIntradayPriceStyle(style: string): boolean {
  return style === INTRADAY_PRICE_STYLE || style === INTRADAY_5D_PRICE_STYLE;
}

/** 5 日分时的读取窗口：最近几场的起止时间，以及装下对应周期 bar 的深度。 */
export interface Intraday5DayWindow {
  readonly from: number;
  readonly to: number;
  readonly bars: number;
  readonly timeframe: string;
}

/**
 * 最近 N 场的分时范围。
 * @param clock - venue 时钟；24x7、无时钟或非法时 undefined。
 * @param now - 当前时刻（epoch 毫秒）。
 * @param count - 场数，缺省 5。
 * @returns 首场开盘到末场收盘、对应周期与按开市分钟估算的 bar 深度。
 */
export function intraday5DayWindow(
  clock: VenueClock | undefined,
  now: number,
  count = INTRADAY_5D_SESSIONS,
  timeframe = INTRADAY_5D_TIMEFRAME,
): Intraday5DayWindow | undefined {
  const sessions = recentSessions(clock, now, count);
  if (sessions.length === 0) return undefined;
  const from = sessions[0]!.start;
  const to = sessions[sessions.length - 1]!.end;
  const minutes = openWindows(clock, { from, to }, 'regular')
    .reduce((sum, [start, end]) => sum + Math.max(0, end - start) / 60_000, 0);
  const barMinutes = Math.max(1, (timeframeMsOf(timeframe) ?? 300_000) / 60_000);
  const bufferBars = Math.max(1, Math.ceil(60 / barMinutes));
  return {
    from,
    to,
    bars: Math.max(1, Math.ceil(minutes / barMinutes) + bufferBars),
    timeframe,
  };
}

/** 分时的唯一身份：结构化字段，不解析 `instrument` 串。 */
export interface IntradaySubject {
  readonly venue: string;
  /** 源侧 ticker，不含 venue/市场段。 */
  readonly ticker: string;
  /** 规范市场键（`stock` / `spot` / `linear-usdt` …）。 */
  readonly market?: string;
  /** 目录资产类别（`equity` / `crypto` …）。 */
  readonly type?: string;
  readonly family?: MarketFamily;
  readonly contract?: ContractSpec;
  readonly session?: 'regular' | 'extended';
}

/** 一根 1 分钟 bar（`FeedBar` 的展示字段）。 */
export interface IntradayBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
  readonly quoteVolume?: number;
}

/** 分时的一个点。`time` 是 epoch 毫秒；`price` 是这一分钟的最后成交价。 */
export interface IntradayPoint {
  readonly time: number;
  readonly price: number;
  readonly average?: number;
  readonly volume?: number;
  readonly amount?: number;
}

/** 一场分时。 */
export interface IntradaySeries {
  readonly previousClose?: number;
  readonly points: readonly IntradayPoint[];
  readonly session: { readonly start: number; readonly end: number; readonly date: string };
  /** 服务端 ticker 带来的当日事实；有就用，没有才从 points 推。 */
  readonly day?: {
    readonly open?: number;
    readonly high?: number;
    readonly low?: number;
    readonly volume?: number;
  };
}

/** 时间轴：每个点的 x 比例（0..1）与刻度。 */
export interface IntradayTimeline {
  readonly x: readonly number[];
  readonly labels: readonly { readonly ratio: number; readonly text: string }[];
  readonly totalMinutes: number;
}

/** 纵轴范围。 */
export interface IntradayScale {
  readonly min: number;
  readonly max: number;
}

/** 事实条。 */
export interface IntradayFacts {
  readonly price?: number;
  readonly previousClose?: number;
  readonly change?: number;
  readonly pct?: number;
  readonly average?: number;
  readonly open?: number;
  readonly high?: number;
  readonly low?: number;
  readonly volume?: number;
}

/** 有限数才收。 */
function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 1 分钟 bar → 分时点（价格用收盘，额用 quoteVolume）。
 * @param bars - 服务端 bar（升序或乱序都行）。
 * @returns 升序、去重（同 time 后者赢）的点。
 */
export function pointsOfBars(bars: readonly IntradayBar[]): IntradayPoint[] {
  const byTime = new Map<number, IntradayPoint>();
  for (const bar of bars) {
    if (!Number.isFinite(bar.time) || !Number.isFinite(bar.close)) continue;
    const volume = finite(bar.volume);
    const amount = finite(bar.quoteVolume);
    byTime.set(bar.time, {
      time: bar.time,
      price: bar.close,
      ...(volume === undefined ? {} : { volume }),
      ...(amount === undefined ? {} : { amount }),
    });
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}

/**
 * 会话累计 VWAP：`Σamount / Σvolume`，缺一段就沿用上一个值。
 * @param points - 升序的分时点（`amount`/`volume` 可缺）。
 * @returns 与 points 等长的均价；从未有过量额的点是 undefined。
 */
export function vwapOf(points: readonly IntradayPoint[]): Array<number | undefined> {
  let amount = 0;
  let volume = 0;
  let last: number | undefined;
  return points.map((point) => {
    const addAmount = finite(point.amount);
    const addVolume = finite(point.volume);
    if (addAmount !== undefined && addVolume !== undefined && addVolume > 0) {
      amount += addAmount;
      volume += addVolume;
      last = volume > 0 ? amount / volume : last;
    }
    return last;
  });
}

/**
 * 合并两批点：按 `time` 去重（后者赢），重算均价。
 * @param previous - 已有的点。
 * @param incoming - 新到的点（历史重读/服务端 bar）。
 * @returns 新的升序数组；不改入参。
 */
export function mergeIntraday(
  previous: readonly IntradayPoint[],
  incoming: readonly IntradayPoint[],
): IntradayPoint[] {
  const byTime = new Map<number, IntradayPoint>();
  for (const point of previous) byTime.set(point.time, point);
  for (const point of incoming) byTime.set(point.time, point);
  const merged = [...byTime.values()].sort((left, right) => left.time - right.time);
  const averages = vwapOf(merged);
  return merged.map((point, index) => {
    const average = averages[index];
    return average === undefined ? point : { ...point, average };
  });
}

const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

/** 某个时刻在时区里的「当天第几分钟」。 */
function localMinutes(timezone: string, time: number): number {
  let formatter = FORMATTERS.get(timezone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    FORMATTERS.set(timezone, formatter);
  }
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(time)) {
    if (part.type === 'hour') hour = Number(part.value);
    else if (part.type === 'minute') minute = Number(part.value);
  }
  return hour * 60 + minute;
}

/** `HH:MM` → 分钟。 */
function minutesOf(value: string): number {
  const [hours = '0', minutes = '0'] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/** 分钟 → `HH:MM`。 */
function clockOf(minutes: number): string {
  const value = Math.max(0, Math.min(24 * 60, Math.round(minutes)));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

/**
 * 会话时间轴：午休压缩，x = 已交易分钟 / 全天分钟。
 * @param clock - venue 时钟；缺失时按索引平均铺。
 * @param series - 分时（只用 points 与 session）。
 * @returns 每个点的 x 与时间刻度。
 */
export function sessionTimelineOf(
  clock: VenueClock | undefined,
  series: IntradaySeries,
): IntradayTimeline {
  const points = series.points;
  const sessions = clock?.sessions ?? [];
  if (clock === undefined || sessions.length === 0 || points.length === 0) {
    const last = Math.max(1, points.length - 1);
    return {
      x: points.map((_, index) => index / last),
      labels: points.length === 0
        ? []
        : [0, 0.5, 1].map((ratio) => ({ ratio, text: clockOf(localMinutes(clock?.timezone ?? 'Etc/UTC', points[Math.round(ratio * last)]?.time ?? 0)) })),
      totalMinutes: Math.max(1, points.length),
    };
  }
  const ranges = sessions.map((session) => ({
    open: minutesOf(session.open),
    close: minutesOf(session.close),
  }));
  const total = ranges.reduce((sum, range) => sum + Math.max(0, range.close - range.open), 0) || 1;
  const elapsedOf = (minute: number): number => {
    let elapsed = 0;
    for (const range of ranges) {
      if (minute >= range.close) {
        elapsed += range.close - range.open;
        continue;
      }
      if (minute > range.open) elapsed += Math.min(minute, range.close) - range.open;
      break;
    }
    return Math.max(0, Math.min(total, elapsed));
  };
  const x = points.map((point) => elapsedOf(localMinutes(clock.timezone, point.time)) / total);
  const labels: { ratio: number; text: string }[] = [];
  for (const range of ranges) {
    const entries: { minute: number; text: string }[] = [
      { minute: range.open, text: clockOf(range.open) },
      { minute: (range.open + range.close) / 2, text: clockOf((range.open + range.close) / 2) },
      { minute: range.close, text: clockOf(range.close) },
    ];
    for (const entry of entries) {
      const ratio = elapsedOf(entry.minute) / total;
      const previous = labels.at(-1);
      if (previous !== undefined && Math.abs(previous.ratio - ratio) < 1e-9) {
        labels[labels.length - 1] = { ratio, text: `${previous.text}/${entry.text}` };
      } else {
        labels.push({ ratio, text: entry.text });
      }
    }
  }
  return { x, labels, totalMinutes: total };
}

/**
 * 纵轴：有昨收时以昨收为中轴上下等距；没有时按数据范围留 6%。
 * @param points - 分时点。
 * @param previousClose - 昨收。
 * @returns 上下界（含留白）。
 */
export function intradayScaleOf(points: readonly IntradayPoint[], previousClose: number | undefined): IntradayScale {
  const values: number[] = [];
  for (const point of points) {
    values.push(point.price);
    if (point.average !== undefined) values.push(point.average);
  }
  const finiteValues = values.filter((value) => Number.isFinite(value));
  if (finiteValues.length === 0) return { min: 0, max: 1 };
  const low = Math.min(...finiteValues);
  const high = Math.max(...finiteValues);
  if (previousClose !== undefined && previousClose > 0) {
    const half = Math.max(high - previousClose, previousClose - low, previousClose * 0.001) * 1.06;
    return { min: previousClose - half, max: previousClose + half };
  }
  const pad = (high - low || Math.max(Math.abs(high), 1) * 0.01) * 0.06;
  return { min: low - pad, max: high + pad };
}

/**
 * 事实条：最新/涨跌/均价/开高低/量；服务端 ticker 的当日事实优先。
 * @param series - 分时。
 * @returns 事实（缺的字段就是 undefined，不补 0）。
 */
export function intradayFactsOf(series: IntradaySeries): IntradayFacts {
  const points = series.points;
  const last = points.at(-1);
  const price = last?.price;
  const previousClose = series.previousClose;
  const change = price !== undefined && previousClose !== undefined ? price - previousClose : undefined;
  const pct = change !== undefined && previousClose !== undefined && previousClose !== 0
    ? (change / previousClose) * 100
    : undefined;
  const prices = points.map((point) => point.price).filter((value) => Number.isFinite(value));
  const volume = series.day?.volume ?? points.reduce((sum, point) => sum + (finite(point.volume) ?? 0), 0);
  return {
    ...(price === undefined ? {} : { price }),
    ...(previousClose === undefined ? {} : { previousClose }),
    ...(change === undefined ? {} : { change }),
    ...(pct === undefined ? {} : { pct }),
    ...(last?.average === undefined ? {} : { average: last.average }),
    open: series.day?.open ?? points[0]?.price,
    high: series.day?.high ?? (prices.length === 0 ? undefined : Math.max(...prices)),
    low: series.day?.low ?? (prices.length === 0 ? undefined : Math.min(...prices)),
    ...(volume === 0 && series.day?.volume === undefined ? {} : { volume }),
  };
}

/**
 * 前端缓存键：一场分时一份。
 * @param subject - 结构化身份。
 * @param sessionDate - 当地交易日 `YYYY-MM-DD`。
 * @returns localStorage 键。
 */
export function intradayCacheKey(subject: IntradaySubject, sessionDate: string): string {
  return ['dsh-invest:intraday', instrumentRefKey(subject), subject.session ?? 'regular', sessionDate].join('\0');
}

const LOCAL_DATE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

/**
 * 某个时刻在时区里的当地日期 `YYYY-MM-DD`。
 * @param time - epoch 毫秒。
 * @param timezone - IANA 时区。
 * @returns 当地日期。
 */
export function localDateOf(time: number, timezone: string): string {
  let formatter = LOCAL_DATE_FORMATTERS.get(timezone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    LOCAL_DATE_FORMATTERS.set(timezone, formatter);
  }
  return formatter.format(time);
}
/** UTC 零点的日线时间是交易日标签。其他日线用实际开盘或收盘时刻。 */
export function dailyBarDateOf(time: number, timezone = 'UTC'): string {
  return time % 86_400_000 === 0 ? new Date(time).toISOString().slice(0, 10) : localDateOf(time, timezone);
}

/** 图表取最近展示场的前一场。撮合以分钟 bar 的日期为准，涵盖开盘前集合竞价。 */
export function previousSessionDateOf(clock: VenueClock, now: number, minuteDate?: string): string | undefined {
  const sessions = recentSessions(clock, now, 2);
  const date = minuteDate ?? sessions.at(-1)?.date;
  if (!date) return undefined;
  return sessions.reverse().find(session => session.date < date)?.date;
}

/** 必须精确命中交易日，缺行时不能挪用更旧的价格。 */
export function dailyBarForDate<T extends { time: number; close: number }>(
  bars: readonly T[], timezone: string, date: string,
): T | undefined {
  for (let index = bars.length - 1; index >= 0; index--) {
    const bar = bars[index]!;
    if (Number.isFinite(bar.close) && Number.isFinite(new Date(bar.time).getTime())
      && dailyBarDateOf(bar.time, timezone) === date) return bar;
  }
  return undefined;
}
