/** 上游响应里的标量读取与 K 线解析。 */

import type { Bar } from 'dsh-invest';

const DAY = 86_400_000;
const NS_PER_MS = 1_000_000;

/** 普通对象：字面量/JSON 对象，不是数组。 */
export function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 非空字符串；上游的 `null` / `''` 都按缺字段处理。 */
export function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/** 有限数；数字字符串也认（部分聚合字段是字符串）。 */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** `results` 数组（缺失时返回空数组）。 */
export function resultsOf(body: unknown): readonly unknown[] {
  const results = recordOf(body)?.['results'];
  return Array.isArray(results) ? results : [];
}

/** 日线 / 周线 / 月线统一折到 UTC 零点。 */
export function dayFloor(ms: number): number {
  return Math.floor(ms / DAY) * DAY;
}

/** 一根聚合 bar 的基本字段。 */
interface AggRow {
  readonly t: number;
  readonly o: number;
  readonly h: number;
  readonly l: number;
  readonly c: number;
  readonly v?: number;
  readonly vw?: number;
}

function aggRowOf(row: Record<string, unknown>): AggRow | undefined {
  const t = numberOf(row['t']);
  const o = numberOf(row['o']);
  const h = numberOf(row['h']);
  const l = numberOf(row['l']);
  const c = numberOf(row['c']);
  if (t === undefined || o === undefined || h === undefined || l === undefined || c === undefined) return undefined;
  return { t, o, h, l, c, v: numberOf(row['v']), vw: numberOf(row['vw']) };
}

function barOf(row: AggRow, eventTime: number): Bar {
  return {
    // EpochMs 没有公开构造器；provider 里只能把它当数字转过去。
    eventTime: eventTime as unknown as Bar['eventTime'],
    open: row.o,
    high: row.h,
    low: row.l,
    close: row.c,
    ...(row.v === undefined ? {} : { volume: row.v }),
    ...(row.v === undefined || row.vw === undefined ? {} : { amount: row.v * row.vw }),
  };
}

/**
 * 股票 / 指数 / 外汇 / 加密共用的 v2 聚合响应 → `Bar[]`。
 * @param body - `/v2/aggs/ticker/.../range/...` 的响应体。
 * @param timeframe - 契约周期；日 / 周 / 月折到 UTC 零点。
 */
export function aggsBars(body: unknown, timeframe: string): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const raw of resultsOf(body)) {
    const row = recordOf(raw);
    if (row === undefined) continue;
    const agg = aggRowOf(row);
    if (agg === undefined) continue;
    const eventTime = timeframe === '1m' || timeframe === '5m' || timeframe === '15m'
      || timeframe === '30m' || timeframe === '1h'
      ? agg.t
      : dayFloor(agg.t);
    byTime.set(eventTime, barOf(agg, eventTime));
  }
  return [...byTime.values()].sort((left, right) => left.eventTime - right.eventTime);
}

/**
 * 期货聚合响应 → `Bar[]`（时间戳是纳秒字符串 / 数字）。
 *
 * `1d` 用 `session_end_date` 的 UTC 零点：期货一个 session 从上一晚开始，按
 * `window_start` 折日会把日期提前一天。周 / 月沿用周期开始时间。
 */
export function futuresBars(body: unknown, timeframe: string): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const raw of resultsOf(body)) {
    const row = recordOf(raw);
    if (row === undefined) continue;
    const startNs = numberOf(row['window_start']);
    const o = numberOf(row['open']);
    const h = numberOf(row['high']);
    const l = numberOf(row['low']);
    const c = numberOf(row['close']);
    if (startNs === undefined || o === undefined || h === undefined || l === undefined || c === undefined) continue;
    let eventTime: number | undefined;
    if (timeframe === '1d') {
      const end = textOf(row['session_end_date']);
      const parsed = end === undefined ? undefined : Date.parse(`${end}T00:00:00Z`);
      eventTime = parsed === undefined || Number.isNaN(parsed) ? dayFloor(startNs / NS_PER_MS) : parsed;
    } else if (timeframe === '1m' || timeframe === '5m' || timeframe === '15m' || timeframe === '30m' || timeframe === '1h') {
      eventTime = Math.floor(startNs / NS_PER_MS);
    } else {
      eventTime = dayFloor(startNs / NS_PER_MS);
    }
    const volume = numberOf(row['volume']);
    const amount = numberOf(row['dollar_volume']);
    byTime.set(eventTime, {
      eventTime: eventTime as unknown as Bar['eventTime'],
      open: o,
      high: h,
      low: l,
      close: c,
      ...(volume === undefined ? {} : { volume }),
      ...(amount === undefined ? {} : { amount }),
    });
  }
  return [...byTime.values()].sort((left, right) => left.eventTime - right.eventTime);
}
