/**
 * 自选行情里的分时 spark 与核心历史库的接缝。
 *
 * spark 是 `WatchlistQuote` 上的一个收盘窗口，原来跟着整份行情一起写进
 * localStorage。现在**持久副本只留在核心的 IndexedDB 历史库**里：写盘前把
 * `spark`/`sparkAverage` 摘掉，重开时再从这里异步水合回来。
 *
 * 键用报价行自带的 venue/ticker，`timeframe` 取 `sparkInterval`（缺省 `1m`）、
 * `session: 'spark'`；
 * 点时间优先用 `sparkTimes`（真实 bar 时间），老载荷没有时才按 `asOf` 向前推。
 * 每次写覆盖整条窗口 —— spark 是「最近一窗」，不是可追加的历史。
 *
 * @module dsh-invest-watchlist/client/history
 */

import type { InvestHistoryApi, WatchlistQuote } from 'dsh-invest/client/service';

/** 一分钟。 */
const MINUTE = 60_000;

/** 没有 `sparkTimes` 时按这个周期推算点间距。 */
const SPARK_INTERVAL_MS: Readonly<Record<string, number>> = {
  '1m': MINUTE,
  '5m': 5 * MINUTE,
  '15m': 15 * MINUTE,
  '30m': 30 * MINUTE,
  '1h': 60 * MINUTE,
  '1d': 24 * 60 * MINUTE,
};

/**
 * 历史库；核心没给时为 undefined，调用方回退旧载荷缓存。
 *
 * 放在 `globalThis` 上而不是模块变量：入口 bundle 与本包的 lazy chunk
 * (`client.watchlist.js`) 各有一份本模块实例，模块变量在两边不共享 ——
 * 入口里 `set` 了，表格那份仍然是 `undefined`（实测：spark 仍落 localStorage、
 * 历史库为空）。
 */
const PORT_KEY = '__dshInvestWatchlistHistory';

function portOf(): InvestHistoryApi | undefined {
  return (globalThis as Record<string, unknown>)[PORT_KEY] as InvestHistoryApi | undefined;
}

/** 核心服务晚到/HMR 重挂时替换。 */
export function setWatchlistHistory(next: InvestHistoryApi | undefined): void {
  (globalThis as Record<string, unknown>)[PORT_KEY] = next;
}

/** 当前历史库面。 */
export function watchlistHistory(): InvestHistoryApi | undefined {
  return portOf();
}

/** 报价行 → 历史库身份；缺 venue/ticker 时 undefined。 */
function queryOf(quote: WatchlistQuote): {
  venue: string;
  ticker: string;
  timeframe: string;
  session: string;
} | undefined {
  /* 报价行自带 venue/ticker;身份就是这两个字段,没有需要拆的串。 */
  const venue = quote.venue?.trim() ?? '';
  const ticker = quote.ticker?.trim() ?? '';
  if (venue === '' || ticker === '') return undefined;
  return { venue, ticker, timeframe: quote.sparkInterval ?? '1m', session: 'spark' };
}

/** 一份 quote 的 spark/average/volume → 历史库点。 */
function pointsOf(quote: WatchlistQuote): readonly {
  time: number;
  value: number;
  average?: number;
  volume?: number;
}[] {
  const values = quote.spark;
  if (values === undefined || values.length < 2) return [];
  const average = quote.sparkAverage;
  const volumes = quote.sparkVolume;
  const times = quote.sparkTimes;
  const step = (quote.sparkInterval === undefined ? MINUTE : SPARK_INTERVAL_MS[quote.sparkInterval]) ?? MINUTE;
  const start = quote.asOf - (values.length - 1) * step;
  return values.map((value, index) => ({
    // 有真实 bar 时间就用它;老载荷没有时才按走势周期往回推。
    time: times?.[index] ?? start + index * step,
    value,
    ...(average !== undefined && average.length === values.length && Number.isFinite(average[index])
      ? { average: average[index]! }
      : {}),
    ...(volumes !== undefined && volumes.length === values.length && Number.isFinite(volumes[index])
      ? { volume: volumes[index]! }
      : {}),
  }));
}

/** 把行情里的 spark 写进历史库；失败静默（spark 只是走势列）。 */
export function rememberSparks(quotes: readonly WatchlistQuote[]): void {
  const target = portOf();
  if (target === undefined) return;
  for (const quote of quotes) {
    const query = queryOf(quote);
    if (query === undefined) continue;
    const points = pointsOf(quote);
    if (points.length === 0) continue;
    void target.writeLine(query, points).catch(() => { /* 缓存写失败不影响行情 */ });
  }
}

/** 行情落盘前摘掉 spark/average/times/volume：持久副本只在历史库。 */
export function stripSpark(quote: WatchlistQuote): WatchlistQuote {
  if (quote.spark === undefined && quote.sparkAverage === undefined && quote.sparkTimes === undefined
    && quote.sparkVolume === undefined) {
    return quote;
  }
  const {
    spark: _spark,
    sparkAverage: _average,
    sparkTimes: _times,
    sparkVolume: _volume,
    ...rest
  } = quote;
  return rest;
}

/**
 * 从历史库补齐缺少 spark 的行情。
 * @param quotes - 缺 spark 的行。
 * @returns 补好的行（补不到的保持原样）。
 */
export async function hydrateSparks(quotes: readonly WatchlistQuote[]): Promise<readonly WatchlistQuote[]> {
  const target = portOf();
  if (target === undefined) return quotes;
  const out: WatchlistQuote[] = [];
  for (const quote of quotes) {
    if (quote.spark !== undefined) {
      out.push(quote);
      continue;
    }
    const query = queryOf(quote);
    if (query === undefined) {
      out.push(quote);
      continue;
    }
    let points: Awaited<ReturnType<InvestHistoryApi['readLine']>>;
    try {
      points = await target.readLine(query);
    } catch {
      points = undefined;
    }
    if (points === undefined || points.length < 2) {
      out.push(quote);
      continue;
    }
    const spark = points.map((point) => point.value);
    const sparkTimes = points.map((point) => point.time);
    const average = points.every((point) => point.average !== undefined)
      ? points.map((point) => point.average!)
      : undefined;
    const volume = points.every((point) => point.volume !== undefined)
      ? points.map((point) => point.volume!)
      : undefined;
    out.push({
      ...quote,
      spark,
      sparkTimes,
      ...(average === undefined ? {} : { sparkAverage: average }),
      ...(volume === undefined ? {} : { sparkVolume: volume }),
    });
  }
  return out;
}
