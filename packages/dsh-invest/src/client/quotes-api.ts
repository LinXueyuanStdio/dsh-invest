/**
 * 报价的浏览器面（`ctx.invest.quotes`）。
 *
 * 存在的理由：自选与资产两个子插件都要「一批标的的最新价」，而它们**不许**
 * value-import 核心。所以核心把这条推送收成一个窄门面，子插件按存在性探测：
 * 有它就走订阅，没有（没有 mux 端口 / 没有 socket 载体）就继续自己轮询。
 *
 * `subscribe` 返回 `undefined` 表示「这个部署没有这条能力」——不是空订阅。
 * 把「不支持」和「订阅了但一路没数据」分开，子插件才能选对回退路径。
 *
 * @module dsh-invest/client/quotes-api
 */

import type { QuoteRowInput } from '../shared/invest/quote.ts';
import type { WatchlistQuote } from '../shared/watchlist.ts';
import type { MuxStreamStatus } from './mux/client.ts';

/** 订阅选项。 */
export interface InvestQuotesOptions {
  /** 最小推送间隔（秒）；宿主不会比它更快。缺省沿用宿主默认（5）。 */
  readonly refreshSec?: number;
}

/** 一次「可见行 × 可见列字段」的订阅。 */
export interface QuotesRowsNeed {
  readonly rows: readonly QuoteRowInput[];
  readonly fields?: readonly string[];
  readonly refreshSec?: number;
  /** 只要增量帧（核心 `tableDelta` 能力存在时）。 */
  readonly delta?: boolean;
}

/** 一条增量行情：只含表格字段变化的行。 */
export interface QuotesDeltaFrame {
  readonly upsert: readonly WatchlistQuote[];
  readonly base: number;
  readonly seq: number;
}

/** 报价帧的处理面。 */
export interface InvestQuotesHandlers {
  onQuotes(quotes: readonly WatchlistQuote[]): void;
  /** `delta: true` 的订阅在首帧之后收增量。 */
  onQuotesDelta?(delta: QuotesDeltaFrame): void;
  onStatus?(status: MuxStreamStatus): void;
  onError?(code: string, message: string): void;
}

/** 报价的浏览器面。 */
export interface InvestQuotesApi {
  /**
   * 订阅一批标的的报价。
   * @param ids - 标的 id；顺序无关（宿主按排序后的集合归并）。
   * @param options - 节奏与作用域。
   * @param onQuotes - 每帧报价（与 HTTP `/watchlist/quotes` 的 `quotes` 同形）。
   * @param onError - 宿主拒绝或上游失败（可重试，订阅还在）。
   * @param onStatus - 这条订阅的状态变化。
   * @returns 退订函数；**`undefined` = 这个部署不支持订阅**（调用方自己轮询）。
   */
  subscribe(
    ids: readonly string[],
    options: InvestQuotesOptions,
    onQuotes: (quotes: readonly WatchlistQuote[]) => void,
    onError?: (code: string, message: string) => void,
    onStatus?: (status: MuxStreamStatus) => void,
  ): (() => void) | undefined;

  /**
   * 订阅可见行与可见列字段；旧核心没有这个方法。
   * @param need - 行、字段与节奏。
   * @param handlers - 帧/状态/错误。
   * @returns 退订函数；`undefined` = 这个部署不支持。
   */
  subscribeRows?(need: QuotesRowsNeed, handlers: InvestQuotesHandlers): (() => void) | undefined;
}

/** 造报价门面。 */
export function createInvestQuotesApi(options: {
  /**
   * 取当前端口。
   *
   * 做成函数而不是构造时抓一个值：端口要等宿主 `connection` 服务到位才装得上，
   * 而这个门面在 `apply` 里就建好了（与 dataset 的 `datasetBackend` 同一条理由）。
   */
  readonly port: () => {
    subscribe(need: { ids: readonly string[]; refreshSec?: number; global?: boolean }, handlers: InvestQuotesHandlers): () => void;
    subscribeRows?(need: QuotesRowsNeed, handlers: InvestQuotesHandlers): () => void;
  } | undefined;
}): InvestQuotesApi {
  return {
    subscribe(ids, quoteOptions, onQuotes, onError, onStatus) {
      const port = options.port();
      if (port === undefined) return undefined;
      return port.subscribe(
        {
          ids,
          ...(quoteOptions.refreshSec === undefined ? {} : { refreshSec: quoteOptions.refreshSec }),
        },
        {
          onQuotes,
          ...(onError === undefined ? {} : { onError }),
          ...(onStatus === undefined ? {} : { onStatus }),
        },
      );
    },
    subscribeRows(need, handlers) {
      const port = options.port();
      if (port === undefined || typeof port.subscribeRows !== 'function') return undefined;
      return port.subscribeRows(need, handlers);
    },
  };
}
