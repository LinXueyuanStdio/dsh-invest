/**
 * ticker 聚合：把一批 instrument id 折成 market ticker 的首帧。
 *
 * 订阅生命周期归 Hub；这里只负责 id → StreamRequest、首帧收集、ticker 不可用时
 * 的 bars 兜底。没有自己的 refcount/重连账本。
 *
 * @module dsh-invest/host/quotes/ticker-aggregator
 */

import type { InvestHub } from '../invest/hub/index.ts';
import type { QuoteBatch, QuoteRow } from '../../shared/invest/quote.ts';
import type { StreamTicker } from '../../shared/invest/stream.ts';
import { marketOfKey } from '../../shared/invest/identity.ts';

/** 一条 ticker 聚合的目标。 */
export interface TickerTarget {
  readonly instrumentId: string;
  readonly venue: string;
  readonly ticker: string;
  readonly family?: 'spot' | 'stock' | 'perp' | 'future' | 'option' | 'fx';
}

/** 聚合面。 */
export interface TickerAggregator {
  read(ids: readonly string[], options?: { readonly workspace?: string }): Promise<QuoteBatch>;
}

/** 构造参数。 */
export interface TickerAggregatorOptions {
  readonly hub: Pick<InvestHub, 'subscribe'>;
  /** 没有 ticker 时的 bars 兜底；返回 undefined 表示这个 id 没价。 */
  readonly bars?: (target: TickerTarget, workspace?: string) => Promise<QuoteRow | undefined>;
  /** 按 venue/ticker 解析规范 marketKey；ticker 聚合用它选 family/contract。 */
  readonly marketOf?: (venue: string, ticker: string) => string | undefined;
  readonly now?: () => number;
  /** 首帧等待上限；超时后走 bars。 */
  readonly timeoutMs?: number;
}

/** `venue:ticker`；没有冒号时 undefined。 */
export function targetOf(id: string): TickerTarget | undefined {
  const at = id.indexOf(':');
  if (at <= 0 || at === id.length - 1) return undefined;
  return { instrumentId: id, venue: id.slice(0, at), ticker: id.slice(at + 1) };
}

function rowOf(id: string, ticker: StreamTicker, now: number): QuoteRow {
  const price = ticker.last ?? ticker.bid ?? ticker.ask;
  if (price === undefined) throw new Error(`ticker ${id} 没有价格`);
  const pct = ticker.changePct;
  const prevClose = pct !== undefined && pct !== -100 ? price / (1 + pct / 100) : undefined;
  const chg = prevClose === undefined ? undefined : price - prevClose;
  return {
    instrumentId: id,
    price,
    ...(prevClose === undefined ? {} : { prevClose }),
    ...(pct === undefined ? {} : { pct }),
    ...(chg === undefined ? {} : { chg }),
    ...(ticker.quoteVolume === undefined ? {} : { amount: ticker.quoteVolume }),
    ...(ticker.baseVolume === undefined ? {} : { volume: ticker.baseVolume }),
    timestamp: ticker.timestamp,
  };
}

/**
 * 造 ticker 聚合器。
 * @param options - Hub、bars 兜底与时钟。
 * @returns 聚合面。
 */
export function createTickerAggregator(options: TickerAggregatorOptions): TickerAggregator {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 1_500;
  return {
    async read(ids, readOptions = {}) {
      const rows: QuoteRow[] = [];
      const missing: string[] = [];
      const asOf = now();

      const one = (id: string): Promise<void> => {
        const target = targetOf(id);
        if (target === undefined) {
          missing.push(id);
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          let settled = false;
          let subscription: { stop(): void } | undefined;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const finish = (row: QuoteRow | undefined): void => {
            if (settled) return;
            settled = true;
            subscription?.stop();
            if (timer !== undefined) clearTimeout(timer);
            if (row === undefined) missing.push(id);
            else rows.push(row);
            resolve();
          };
          const fallback = (): void => {
            if (settled) return;
            settled = true;
            subscription?.stop();
            if (timer !== undefined) clearTimeout(timer);
            if (options.bars === undefined) {
              missing.push(id);
              resolve();
              return;
            }
            void options.bars(target, readOptions.workspace).then(
              (row) => { if (row === undefined) missing.push(id); else rows.push(row); resolve(); },
              () => { missing.push(id); resolve(); },
            );
          };
          timer = setTimeout(fallback, timeoutMs);
          const market = options.marketOf?.(target.venue, target.ticker);
          const parsed = market === undefined ? undefined : marketOfKey(market);
          void options.hub.subscribe(
            target.venue,
            {
              series: {
                venue: target.venue,
                family: parsed?.family ?? target.family ?? 'spot',
                symbol: target.ticker,
                timeframe: '1m',
                ...(parsed?.contract === undefined ? {} : { contract: parsed.contract }),
              },
              channel: 'ticker',
            },
            {
              push(payload) {
                if (settled) return true;
                try {
                  finish(rowOf(id, payload as StreamTicker, now()));
                } catch {
                  /* 坏帧等下一帧；超时再兜底。 */
                }
                return true;
              },
              status() { /* 首帧收集不关心重连状态 */ },
              error() { finish(undefined); },
            },
          ).then(
            (sub) => {
              subscription = sub;
              if (settled) sub.stop();
            },
            () => fallback(),
          );
        });
      };

      await Promise.all(ids.map((id) => one(id)));
      return { rows, asOf, ...(missing.length === 0 ? {} : { missing }) };
    },
  };
}
