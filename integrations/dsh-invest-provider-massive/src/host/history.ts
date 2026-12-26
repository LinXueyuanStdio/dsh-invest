/**
 * history 切面：`/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`
 * 与期货的 `/futures/v1/aggs/{ticker}`。
 *
 * v2 的 `limit` 数的是**基础聚合**（分钟线 / 日线），不是最终 bar：要 300 根
 * 5 分钟线必须传 300 × 5 = 1500。请求按 `sort=desc` 向 `to` 那一侧取，再翻回升序
 * —— 「一页是离 `to` 最近的那一页」。
 */

import type { Bar, EgressPort, HistoryFacet } from 'dsh-invest';
import {
  AGG,
  AGG_LIMIT_MAX,
  DEFAULT_BARS,
  FUTURES_RESOLUTION,
  PAGE_SIZE,
  TIMEFRAME_MS,
  TIMEFRAMES,
  type MassiveTimeframe,
} from '../shared/descriptor.ts';
import type { MassiveAuthOptions } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { callMassive, classifyMassiveError, endpoint } from './http.ts';
import { aggsBars, dayFloor, futuresBars, recordOf, resultsOf } from './parse.ts';
import { instruments, type MassiveInstrumentKind } from './symbols.ts';

export type { MassiveInstrumentKind } from './symbols.ts';

export interface MassiveHistoryOptions {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly now?: () => number;
  readonly kind: MassiveInstrumentKind;
}

/** 纳秒时间戳（futures 聚合用纳秒窗口）。 */
function nsOf(ms: number): string {
  return (BigInt(Math.floor(ms)) * 1_000_000n).toString();
}

interface AggregateRange {
  readonly ticker: string;
  readonly timeframe: MassiveTimeframe;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
  readonly sort?: 'asc' | 'desc';
  /** 跨假期的首个 session 可能从结算日前两晚开始。 */
  readonly sessionStart?: number;
  readonly base?: string;
}

export function aggregateUrl(input: AggregateRange & { readonly adjusted: boolean }): string {
  const agg = AGG[input.timeframe];
  // 日线是交易日标签。把 UTC 零点作为毫秒传给美东市场，会命中前一个当地日。
  const bound = (ms: number) => input.timeframe === '1d' ? new Date(ms).toISOString().slice(0, 10) : ms;
  return endpoint(
    `/v2/aggs/ticker/${encodeURIComponent(input.ticker)}/range/${agg.multiplier}/${agg.timespan}/${bound(input.from)}/${bound(input.to)}`,
    {
      adjusted: input.adjusted,
      sort: input.sort ?? 'desc',
      limit: Math.min(AGG_LIMIT_MAX, input.limit * agg.base),
    },
    input.base,
  );
}

/** 期货 v1 按最终 bar 计数。session 的 window_start 属于结算日前一天。 */
export function futuresAggregateUrl(input: AggregateRange): string {
  const session = input.timeframe === '1d';
  return endpoint(
    `/futures/v1/aggs/${encodeURIComponent(input.ticker)}`,
    {
      resolution: FUTURES_RESOLUTION[input.timeframe],
      'window_start.gte': nsOf(session ? (input.sessionStart ?? dayFloor(input.from) - TIMEFRAME_MS['1d']) : input.from),
      'window_start.lte': nsOf(session ? dayFloor(input.to) - 1 : input.to),
      limit: Math.min(AGG_LIMIT_MAX, input.limit),
      sort: `window_start.${input.sort ?? 'desc'}`,
    },
    input.base,
  );
}

/** 湖从最早一根向后回填，图表从最新一根向前取。两条路径共用同一时间轴。 */
export async function readAggregateBars(
  options: MassiveHistoryOptions, port: EgressPort,
  range: AggregateRange & { readonly adjusted: boolean; readonly supplied?: Readonly<Record<string, string>> },
): Promise<{ bars: Bar[]; complete: boolean }> {
  const futures = options.kind === 'futures';
  const input = { ...range, base: options.base };
  const body = await callMassive({
    fetch: port.fetchJson,
    url: futures ? futuresAggregateUrl(input) : aggregateUrl(input),
    auth: options.auth, bucket: instruments[options.kind].bucket, gate: options.gate, supplied: range.supplied,
  });
  const bars = (futures ? futuresBars : aggsBars)(body, range.timeframe);
  const page = recordOf(body);
  // 节日停报需要完整的 v2 响应。截断、坏行、未确认的空页都不能变成永久缺口断言。
  const complete = !futures && page?.['status'] === 'OK' && !page['next_url']
    && (page['results'] === undefined || Array.isArray(page['results']))
    && (page['queryCount'] === undefined || Number(page['queryCount']) < range.limit * AGG[range.timeframe].base)
    && page['resultsCount'] === bars.length && resultsOf(body).length === bars.length
    && bars.length < range.limit;
  return { bars: bars.filter((bar) => bar.eventTime >= range.from && bar.eventTime <= range.to), complete };
}

/**
 * 造 history 切面。
 * @param options - kind、认证、令牌闸、origin 与时钟。
 * @returns 历史 K 线。
 */
export function massiveHistoryFacet(options: MassiveHistoryOptions): HistoryFacet {
  const now = options.now ?? (() => Date.now());
  const { symbol: symbolOf, market, plane } = instruments[options.kind];
  return {
    caps: {
      timeframes: [...TIMEFRAMES],
      pageSize: PAGE_SIZE,
      adjust: options.kind === 'stock' ? ['none', 'qfq'] : ['none'],
      planes: { [market]: plane },
    },
    async fetch(q, port) {
      const ticker = symbolOf(q.series.symbol);
      if (ticker === undefined) throw new Error(`${q.series.symbol} 不是 Massive 的 ${options.kind} 代码`);
      const timeframe = q.series.timeframe;
      if (!(TIMEFRAMES as readonly string[]).includes(timeframe)) {
        throw new Error(`massive 不支持周期 ${String(timeframe)}`);
      }
      const tf = timeframe as MassiveTimeframe;
      const to = Number.isFinite(q.to) ? (q.to as number) : now();
      const limit = Math.max(1, Math.min(q.limit ?? DEFAULT_BARS, PAGE_SIZE));
      const from = Number.isFinite(q.from) ? (q.from as number) : to - limit * TIMEFRAME_MS[tf];
      const adjusted = options.kind === 'stock' && q.series.adjust === 'qfq';

      const { bars } = await readAggregateBars(options, port, {
        ticker, timeframe: tf, from, to, limit, adjusted, supplied: q.credentials,
      });
      return { bars: bars.slice(-limit) };
    },
    classifyError: classifyMassiveError,
  };
}
