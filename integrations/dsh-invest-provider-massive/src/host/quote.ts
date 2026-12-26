/**
 * quote 切面：先走一次可以批量取的美股快照；快照端点不在当前套餐里（HTTP 403）时
 * 退到逐只的最近两根日线 —— 免费 Basic 档没有快照，但日线聚合仍然可读。
 *
 * 两条路的报价时间口径不同：快照的 `updated` 是纳秒，日线是 UTC 零点。行里带
 * `timestamp`，消费方据此知道数据点是什么时候的。
 */

import type { QuoteBatch, QuoteFacet, QuoteRow, QuoteTarget } from 'dsh-invest';
import type { MassiveAuthOptions } from './auth.ts';
import { resolveKey } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { callMassive, endpoint, MassiveError, requestJson, tokenlessError } from './http.ts';
import { aggsBars, numberOf, recordOf, textOf } from './parse.ts';
import { massiveStockSymbolOf } from './symbols.ts';

/** 一次报价读取里最多多少只（快照端点的 `tickers` 查询串）。 */
export const QUOTE_BATCH = 50;
const NS_PER_MS = 1_000_000;
const DAY = 86_400_000;

/** 快照里的一只 → 报价字段。 */
export function quoteOfSnapshot(raw: unknown): {
  readonly price: number;
  readonly prevClose?: number;
  readonly pct?: number;
  readonly chg?: number;
  readonly volume?: number;
  readonly amount?: number;
  readonly timestamp: number;
} | undefined {
  const row = recordOf(raw);
  if (row === undefined) return undefined;
  const day = recordOf(row['day']);
  const prevDay = recordOf(row['prevDay']);
  const lastTrade = recordOf(row['lastTrade']);
  const min = recordOf(row['min']);
  const price = numberOf(lastTrade?.['p'])
    ?? numberOf(min?.['c'])
    ?? numberOf(day?.['c']);
  if (price === undefined || price <= 0) return undefined;
  const prevClose = numberOf(prevDay?.['c']);
  const volume = numberOf(day?.['v']);
  const vw = numberOf(day?.['vw']);
  const updated = numberOf(row['updated']);
  const lastTradeTime = numberOf(lastTrade?.['t']);
  const timestamp = Math.floor((updated ?? lastTradeTime ?? 0) / NS_PER_MS)
    || Date.now();
  return {
    price,
    ...(prevClose === undefined || prevClose <= 0 ? {} : { prevClose }),
    ...(numberOf(row['todaysChangePerc']) === undefined ? {} : { pct: numberOf(row['todaysChangePerc'])! }),
    ...(numberOf(row['todaysChange']) === undefined ? {} : { chg: numberOf(row['todaysChange'])! }),
    ...(volume === undefined ? {} : { volume }),
    ...(volume === undefined || vw === undefined ? {} : { amount: volume * vw }),
    timestamp,
  };
}

/** 快照响应里的 `tickers` 数组。 */
export function snapshotRowsOf(body: unknown): readonly unknown[] {
  const tickers = recordOf(body)?.['tickers'];
  return Array.isArray(tickers) ? tickers : [];
}

/**
 * 用最近两根日线合成一条报价：`price` 是最后一根的收盘，`prevClose` 是前一根的收盘。
 * @param body - `/v2/aggs/ticker/{ticker}/range/1/day/...` 的响应。
 * @param ticker - 源侧代码。
 */
export function quoteOfDailyBars(body: unknown): {
  readonly price: number;
  readonly prevClose?: number;
  readonly pct?: number;
  readonly chg?: number;
  readonly volume?: number;
  readonly amount?: number;
  readonly timestamp: number;
} | undefined {
  const bars = aggsBars(body, '1d').filter((bar) => bar.close > 0);
  const last = bars[bars.length - 1];
  if (last === undefined) return undefined;
  const prior = bars[bars.length - 2];
  const prevClose = prior?.close;
  const chg = prevClose === undefined || prevClose <= 0 ? undefined : last.close - prevClose;
  const pct = prevClose === undefined || prevClose <= 0 || chg === undefined ? undefined : (chg / prevClose) * 100;
  return {
    price: last.close,
    ...(prevClose === undefined || prevClose <= 0 ? {} : { prevClose }),
    ...(chg === undefined ? {} : { chg }),
    ...(pct === undefined ? {} : { pct }),
    ...(last.volume === undefined ? {} : { volume: last.volume }),
    ...(last.amount === undefined ? {} : { amount: last.amount }),
    timestamp: last.eventTime,
  };
}

/** 把快照行按 ticker 归一（只收美股文法内的代码）。 */
function snapshotByTicker(body: unknown): Map<string, ReturnType<typeof quoteOfSnapshot>> {
  const map = new Map<string, ReturnType<typeof quoteOfSnapshot>>();
  for (const raw of snapshotRowsOf(body)) {
    const row = recordOf(raw);
    if (row === undefined) continue;
    const ticker = textOf(row['ticker']);
    if (ticker === undefined) continue;
    const quote = quoteOfSnapshot(row);
    if (quote !== undefined) map.set(ticker.toUpperCase(), quote);
  }
  return map;
}

/**
 * 造 quote 切面。
 * @param options - 认证面、令牌闸、origin 与时钟。
 * @returns 批量报价（快照 → 日线回退）。
 */
export function massiveQuoteFacet(options: {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly now?: () => number;
}): QuoteFacet {
  const now = options.now ?? (() => Date.now());
  return {
    caps: { markets: ['stock'], batch: QUOTE_BATCH },
    async quote(targets: readonly QuoteTarget[], port): Promise<QuoteBatch> {
      const key = await resolveKey(options.auth);
      if (key === undefined) throw tokenlessError();
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      const covered = targets.slice(0, QUOTE_BATCH);
      for (const target of targets.slice(QUOTE_BATCH)) missing.push(target);

      const byTicker = new Map<string, ReturnType<typeof quoteOfSnapshot>>();
      let snapshotReady = false;
      try {
        for (let index = 0; index < covered.length; index += QUOTE_BATCH) {
          const chunk = covered.slice(index, index + QUOTE_BATCH);
          const tickers = chunk.map((target) => target.ticker).join(',');
          const body = await requestJson({
            fetch: port.fetchJson,
            url: endpoint('/v2/snapshot/locale/us/markets/stocks/tickers', { tickers }, options.base),
            key,
            bucket: 'stocks',
            ...(options.gate === undefined ? {} : { gate: options.gate }),
          });
          for (const [ticker, quote] of snapshotByTicker(body)) byTicker.set(ticker, quote);
        }
        snapshotReady = true;
      } catch (error) {
        if (!(error instanceof MassiveError) || error.code !== 'forbidden') throw error;
      }

      for (const target of covered) {
        const symbol = massiveStockSymbolOf(target.ticker);
        const quote = snapshotReady ? byTicker.get(target.ticker.toUpperCase()) : undefined;
        if (quote !== undefined) {
          rows.push({
            ...target,
            price: quote.price,
            timestamp: quote.timestamp,
            ...(quote.prevClose === undefined ? {} : { prevClose: quote.prevClose }),
            ...(quote.pct === undefined ? {} : { pct: quote.pct }),
            ...(quote.chg === undefined ? {} : { chg: quote.chg }),
            ...(quote.volume === undefined ? {} : { volume: quote.volume }),
            ...(quote.amount === undefined ? {} : { amount: quote.amount }),
          });
          continue;
        }
        if (symbol === undefined) {
          missing.push(target);
          continue;
        }
        try {
          const to = now();
          const body = await callMassive({
            fetch: port.fetchJson,
            url: endpoint(
              `/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/${to - 14 * DAY}/${to}`,
              { adjusted: false, sort: 'desc', limit: 2 },
              options.base,
            ),
            auth: options.auth,
            bucket: 'stocks',
            ...(options.gate === undefined ? {} : { gate: options.gate }),
          });
          const daily = quoteOfDailyBars(body);
          if (daily === undefined) {
            missing.push(target);
            continue;
          }
          rows.push({
            ...target,
            price: daily.price,
            timestamp: daily.timestamp,
            ...(daily.prevClose === undefined ? {} : { prevClose: daily.prevClose }),
            ...(daily.pct === undefined ? {} : { pct: daily.pct }),
            ...(daily.chg === undefined ? {} : { chg: daily.chg }),
            ...(daily.volume === undefined ? {} : { volume: daily.volume }),
            ...(daily.amount === undefined ? {} : { amount: daily.amount }),
          });
        } catch (error) {
          if (error instanceof MassiveError && error.code === 'missing-key') throw error;
          if (error instanceof MassiveError && (error.code === 'unauthorized' || error.code === 'forbidden')) throw error;
          // 单只失败（含本地闸的 rate-limited）放 missing，让宿主走它自己的回落。
          missing.push(target);
        }
      }

      return {
        rows,
        asOf: now(),
        ...(missing.length === 0 ? {} : { missing }),
      };
    },
  };
}
