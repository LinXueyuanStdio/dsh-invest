/**
 * Vela 买卖价（`quote` 渲染特征）的数据接线。
 *
 * Vela 只负责画：最新买一/卖一由行情流的 `bidsAsks` 通道推来，经
 * `chart.renderer.set('quote', …)` 交过去。没有这个通道的源不订阅。
 *
 * @module dsh-invest/client/chart/chart-quote
 */

import type { StreamBidAsk } from '../../shared/invest/stream.ts';
import type { BidsAsksQuery } from '../stream-types.ts';
import type { LiveGate } from './live-gate.ts';

/** Vela 图表上 `quote` 特征留给宿主的那一面。 */
export interface QuoteChart {
  readonly renderer: {
    set(name: 'quote', value: { bid?: number | null; ask?: number | null } | null): void;
  };
  on(event: 'market:changed', listener: (info: { readonly symbol: string }) => void): () => void;
}

/** 订阅最优买卖档的行情面。 */
export interface QuoteFeed {
  subscribeBidsAsks(
    query: BidsAsksQuery,
    onQuote: (quote: StreamBidAsk) => void,
    onError?: (code: string, message: string) => void,
  ): () => void;
}

/** 一张图上的买卖价接线参数。 */
export interface CellQuoteOptions {
  readonly chart: QuoteChart;
  readonly initialSymbol: string;
  /** 某个标的的最优买卖档查询；源没有该通道时 undefined。 */
  readonly queryOf: (symbol: string) => BidsAsksQuery | undefined;
  readonly feed: QuoteFeed;
  readonly gate?: LiveGate;
  /** 回放期间不显示实时报价。 */
  readonly replaying?: () => boolean;
}

/** 买卖价接线的句柄。 */
export interface CellQuoteHandle {
  /** 可见性或回放状态变了，重新判断是否该订阅。 */
  refresh(): void;
  /** 拆掉行情订阅、事件订阅与图上最后一帧报价。 */
  stop(): void;
}

function finiteOrNull(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/**
 * 把一张图的 `quote` 接到行情流。
 *
 * 市场切换时先清掉旧标的的报价；隐藏与回放时先撤订阅，回来时重新订阅。
 * @param options - 图、查询与行情面。
 * @returns 句柄。
 */
export function watchCellQuote(options: CellQuoteOptions): CellQuoteHandle {
  let symbol = options.initialSymbol;
  let offFeed: (() => void) | undefined;
  let offGate: (() => void) | undefined;
  let shown = false;
  let stopped = false;

  const visible = (): boolean =>
    (options.gate === undefined || options.gate.isVisible())
    && !(options.replaying?.() === true);

  const clear = (): void => {
    if (!shown) return;
    shown = false;
    try { options.chart.renderer.set('quote', null); } catch { /* 旧渲染器没有这个特征 */ }
  };

  const close = (): void => {
    const off = offFeed;
    offFeed = undefined;
    off?.();
  };

  const open = (): void => {
    if (stopped || offFeed !== undefined || !visible()) return;
    const query = options.queryOf(symbol);
    if (query === undefined) return;
    offFeed = options.feed.subscribeBidsAsks(query, (quote) => {
      if (stopped || !visible()) return;
      shown = true;
      try {
        options.chart.renderer.set('quote', {
          bid: finiteOrNull(quote.bid),
          ask: finiteOrNull(quote.ask),
        });
      } catch { /* 旧渲染器没有这个特征 */ }
    }, () => {
      // 源能力声明了这个通道却仍被拒：保持现有报价，不把用户的选择翻掉。
    });
  };

  const refresh = (): void => {
    if (stopped) return;
    if (visible()) open();
    else {
      close();
      clear();
    }
  };

  const offMarket = options.chart.on('market:changed', ({ symbol: next }) => {
    symbol = next;
    close();
    clear();
    open();
  });

  if (options.gate !== undefined) {
    offGate = options.gate.subscribe(() => { refresh(); });
  }
  refresh();

  return {
    refresh,
    stop() {
      if (stopped) return;
      stopped = true;
      offMarket();
      offGate?.();
      offGate = undefined;
      close();
      clear();
    },
  };
}
