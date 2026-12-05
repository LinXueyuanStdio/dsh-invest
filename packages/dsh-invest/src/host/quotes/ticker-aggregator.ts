/**
 * ticker 聚合：把一批结构化标的折成 market ticker 的首帧。
 *
 * 订阅生命周期归 Hub；这里只负责 target → StreamRequest、首帧收集、ticker 不可用时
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
  /** 规范市场键；给了就不再问 `marketOf`。 */
  readonly market?: string;
  readonly family?: 'spot' | 'stock' | 'perp' | 'future' | 'option' | 'fx';
}

/** 一次 ticker 首帧收集的选项。 */
export interface TickerReadOptions {
  readonly workspace?: string;
  /**
   * 这个 id 还允不允许 bars 兜底,缺省允许。
   *
   * 批量报价切面刚因上游不可用时,调用方会把这里关掉:每只票的兜底是一次日线 +
   * 一次分钟线,一只票就把 1 个请求放大成 2 个。ticker 首帧仍然等 —— 流和 REST
   * 不是同一条链路。
   */
  readonly barsFallback?: (id: string) => boolean;
}

/** 聚合面。 */
export interface TickerAggregator {
  read(targets: readonly TickerTarget[], options?: TickerReadOptions): Promise<QuoteBatch>;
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

/** ticker 帧能落成的字段；只映射帧里出现过的。 */
export type TickerField = 'price' | 'prevClose' | 'pct' | 'chg' | 'open' | 'high' | 'low' | 'volume' | 'amount';

/**
 * 一帧 ticker → 稀疏字段。
 * @param ticker - 上游帧。
 * @returns 只含出现过的字段；`chg` 需要 price 与 prevClose 同时存在。
 */
export function tickerCellsOf(ticker: StreamTicker): Partial<Record<TickerField, number>> {
  const finite = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  const price = [ticker.last, ticker.bid, ticker.ask].find(finite);
  const cells: Partial<Record<TickerField, number>> = {
    ...(price === undefined ? {} : { price }),
    ...(finite(ticker.prevClose) ? { prevClose: ticker.prevClose } : {}),
    ...(finite(ticker.changePct) ? { pct: ticker.changePct } : {}),
    ...(finite(ticker.open) ? { open: ticker.open } : {}),
    ...(finite(ticker.high) ? { high: ticker.high } : {}),
    ...(finite(ticker.low) ? { low: ticker.low } : {}),
    ...(finite(ticker.baseVolume) ? { volume: ticker.baseVolume } : {}),
    ...(finite(ticker.quoteVolume) ? { amount: ticker.quoteVolume } : {}),
  };
  if (price !== undefined && ticker.prevClose !== undefined) cells.chg = price - ticker.prevClose;
  return cells;
}

function rowOf(id: string, ticker: StreamTicker, _now: number): QuoteRow {
  const cells = tickerCellsOf(ticker);
  const price = cells.price;
  if (price === undefined) throw new Error(`ticker ${id} 没有价格`);
  const pct = cells.pct;
  const prevClose = cells.prevClose
    ?? (pct !== undefined && pct !== -100 ? price / (1 + pct / 100) : undefined);
  const chg = cells.chg ?? (prevClose === undefined ? undefined : price - prevClose);
  const extras: Record<string, number> = {};
  for (const key of ['open', 'high', 'low'] as const) {
    const value = cells[key];
    if (value !== undefined) extras[key] = value;
  }
  return {
    instrumentId: id,
    price,
    ...(prevClose === undefined ? {} : { prevClose }),
    ...(pct === undefined ? {} : { pct }),
    ...(chg === undefined ? {} : { chg }),
    ...(cells.amount === undefined ? {} : { amount: cells.amount }),
    ...(cells.volume === undefined ? {} : { volume: cells.volume }),
    ...(Object.keys(extras).length === 0 ? {} : { cells: extras }),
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
    async read(targets, readOptions = {}) {
      const rows: QuoteRow[] = [];
      const missing: string[] = [];
      const asOf = now();

      const one = (target: TickerTarget): Promise<void> => {
        const id = target.instrumentId;
        if (target.venue === '' || target.ticker === '') {
          missing.push(id);
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          let settled = false;
          let subscription: { stop(): void } | undefined;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const market = target.market ?? options.marketOf?.(target.venue, target.ticker);
          // 兜底也吃结构化市场：消费方不必再从 ticker 形状反推。
          const barsTarget: TickerTarget = market === undefined ? target : { ...target, market };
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
            if (options.bars === undefined || readOptions.barsFallback?.(id) === false) {
              missing.push(id);
              resolve();
              return;
            }
            void options.bars(barsTarget, readOptions.workspace).then(
              (row) => { if (row === undefined) missing.push(id); else rows.push(row); resolve(); },
              () => { missing.push(id); resolve(); },
            );
          };
          timer = setTimeout(fallback, timeoutMs);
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

      await Promise.all(targets.map((target) => one(target)));
      return { rows, asOf, ...(missing.length === 0 ? {} : { missing }) };
    },
  };
}
