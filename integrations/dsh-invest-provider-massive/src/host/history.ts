/**
 * history 切面：`/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`
 * 与期货的 `/futures/v1/aggs/{ticker}`。
 *
 * 上游的 `limit` 数的是**基础聚合**（分钟线 / 日线），不是最终 bar：要 300 根
 * 5 分钟线必须传 300 × 5 = 1500。请求按 `sort=desc` 向 `to` 那一侧取，再翻回升序
 * —— 「一页是离 `to` 最近的那一页」。
 */

import type { HistoryFacet, HistoryQuery, InvestBarPage } from 'dsh-invest';
import {
  AGG,
  AGG_LIMIT_MAX,
  DEFAULT_BARS,
  FUTURES_BASE,
  FUTURES_RESOLUTION,
  PAGE_SIZE,
  TIMEFRAME_MS,
  TIMEFRAMES,
  type MassiveTimeframe,
} from '../shared/descriptor.ts';
import type { MassiveAuthOptions } from './auth.ts';
import type { MassiveBucket, TokenGate } from './gate.ts';
import { callMassive, classifyMassiveError, endpoint } from './http.ts';
import { aggsBars, futuresBars } from './parse.ts';
import {
  massiveCryptoSymbolOf,
  massiveFxSymbolOf,
  massiveFuturesSymbolOf,
  massiveIndexSymbolOf,
  massiveStockSymbolOf,
} from './symbols.ts';

export type MassiveInstrumentKind = 'stock' | 'index' | 'fx' | 'crypto' | 'futures';

export interface MassiveHistoryOptions {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly now?: () => number;
  readonly kind: MassiveInstrumentKind;
}

const SYMBOL_OF: Readonly<Record<MassiveInstrumentKind, (raw: string) => string | undefined>> = {
  stock: massiveStockSymbolOf,
  index: massiveIndexSymbolOf,
  fx: massiveFxSymbolOf,
  crypto: massiveCryptoSymbolOf,
  futures: massiveFuturesSymbolOf,
};

/** 各 venue 的资产类别 bucket 与 K 线平面。 */
const BUCKET: Readonly<Record<MassiveInstrumentKind, MassiveBucket>> = {
  stock: 'stocks',
  index: 'indices',
  fx: 'currencies',
  crypto: 'currencies',
  futures: 'futures',
};

const PLANE: Readonly<Record<MassiveInstrumentKind, string>> = {
  stock: 'stock:us',
  index: 'index:us',
  fx: 'fx:global',
  crypto: 'crypto:spot',
  futures: 'future:us',
};

const MARKET_KEY: Readonly<Record<MassiveInstrumentKind, string>> = {
  stock: 'stock',
  index: 'stock',
  fx: 'fx',
  crypto: 'spot',
  futures: 'stock',
};

/** 纳秒时间戳（futures 聚合用纳秒窗口）。 */
function nsOf(ms: number): string {
  return (BigInt(Math.floor(ms)) * 1_000_000n).toString();
}

/** 让测试能断言 URL 的纯函数：v2 聚合端点。 */
export function aggregateUrl(input: {
  readonly ticker: string;
  readonly timeframe: MassiveTimeframe;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
  readonly adjusted: boolean;
  readonly base?: string;
}): string {
  const agg = AGG[input.timeframe];
  return endpoint(
    `/v2/aggs/ticker/${encodeURIComponent(input.ticker)}/range/${agg.multiplier}/${agg.timespan}/${input.from}/${input.to}`,
    {
      adjusted: input.adjusted,
      sort: 'desc',
      limit: Math.min(AGG_LIMIT_MAX, input.limit * agg.base),
    },
    input.base,
  );
}

/** 期货聚合端点。 */
export function futuresAggregateUrl(input: {
  readonly ticker: string;
  readonly timeframe: MassiveTimeframe;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
  readonly base?: string;
}): string {
  return endpoint(
    `/futures/v1/aggs/${encodeURIComponent(input.ticker)}`,
    {
      resolution: FUTURES_RESOLUTION[input.timeframe],
      'window_start.gte': nsOf(input.from),
      'window_start.lte': nsOf(input.to),
      limit: Math.min(AGG_LIMIT_MAX, input.limit * FUTURES_BASE[input.timeframe]),
      sort: 'window_start.desc',
    },
    input.base,
  );
}

/**
 * 造 history 切面。
 * @param options - kind、认证、令牌闸、origin 与时钟。
 * @returns 历史 K 线。
 */
export function massiveHistoryFacet(options: MassiveHistoryOptions): HistoryFacet {
  const now = options.now ?? (() => Date.now());
  const symbolOf = SYMBOL_OF[options.kind];
  const bucket = BUCKET[options.kind];
  const market = MARKET_KEY[options.kind];
  return {
    caps: {
      timeframes: [...TIMEFRAMES],
      pageSize: PAGE_SIZE,
      adjust: options.kind === 'stock' ? ['none', 'qfq'] : ['none'],
      planes: { [market]: PLANE[options.kind] },
    },
    async fetch(q: HistoryQuery, port): Promise<InvestBarPage> {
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
      const adjusted = q.series.adjust === 'qfq';

      const url = options.kind === 'futures'
        ? futuresAggregateUrl({
            ticker, timeframe: tf, to, from, limit,
            ...(options.base === undefined ? {} : { base: options.base }),
          })
        : aggregateUrl({
            ticker, timeframe: tf, from, to, limit, adjusted,
            ...(options.base === undefined ? {} : { base: options.base }),
          });

      const body = await callMassive({
        fetch: port.fetchJson,
        url,
        auth: options.auth,
        bucket,
        ...(options.gate === undefined ? {} : { gate: options.gate }),
        ...(q.credentials === undefined ? {} : { supplied: q.credentials }),
      });
      const bars = options.kind === 'futures' ? futuresBars(body, tf) : aggsBars(body, tf);
      const inside = bars.filter((bar) => bar.eventTime >= from && bar.eventTime <= to);
      return { bars: inside.length > limit ? inside.slice(inside.length - limit) : inside };
    },
    classifyError: classifyMassiveError,
  };
}
