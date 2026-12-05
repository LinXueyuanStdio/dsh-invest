/**
 * 执行会话盘口：`orderbook` 通道的查询与 `DepthSnapshot` → ticket 的档位。
 *
 * 取数走 market 的 `orderbook` 通道；这里不猜价格，空盘口返回空数组。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';
import type { DepthSnapshot } from '../shared/detail.ts';
import { marketOfKey } from '../shared/invest/identity.ts';
import type { BookQuery, PushQuery } from './stream-types.ts';
import type { MarketStream } from './chart/market-stream.ts';
import { marketIdentityOfTicker } from './chart/venue-market.ts';

/** 盘口首帧的等待上限：页面 socket 握手 + 宿主建上游都要时间。 */
const BOOK_FIRST_TIMEOUT_MS = 10_000;

/**
 * instrument → 盘口查询。
 *
 * instrument 已经是行情面 ticker（`linear-usdt:BTC/USDT:USDT`、`700.HK`），
 * 盘口与图表/详情读的是同一份身份，**不要**再按上游符号改写它：把
 * `ANT/USDT:USDT` 的斜杠去掉会得到 `ANTUSDT:USDT`，provider 会把它读成
 * 「venue=ANTUSDT、symbol=USDT」并订阅一个不存在的标的 —— 首帧永远不来，
 * 盘口停在空态，而同一个标的的 K 线/报价是通的。
 *
 * 市场身份取 ticker 自带的市场键前缀（`linear-usdt:` / `inverse-btc:`）或执行器自带的
 * `marketType`。**不能缺这一级**：长桥的 stream 只声明 `stock`、Polymarket 只声明
 * `prediction`，而客户端缺省是 `spot` —— ticker 没有市场键时，订阅在宿主能力检查
 * 那一行就被判 `not-covered`，盘口永远空着。
 */
export function pushQueryOf(venue: string, instrument: string, market: string): PushQuery {
  const identity = marketIdentityOfTicker(instrument) ?? marketOfKey(market.trim().toLowerCase());
  return {
    venue,
    ticker: instrument,
    ...(identity === undefined ? {} : { family: identity.family }),
    ...(identity?.contract === undefined ? {} : { contract: identity.contract }),
  };
}

/*
 * 盘口默认要 10 档：票据只画 7 档，但币安部分档位流的 10 档比 5 档多不了多少，
 * 而 5 档在 7 行的票据里会短一截。查询身份与其余行情通道共用 `pushQueryOf`。
 */
export function bookQueryOf(venue: string, instrument: string, market: string): BookQuery {
  return { ...pushQueryOf(venue, instrument, market), depth: 10 };
}

/** DepthSnapshot 的档位 → ticket 的 OrderBookLevel；首屏与推送共用。 */
export function depthLevelsOf(data: Pick<DepthSnapshot, 'asks' | 'bids'>): readonly OrderBookLevel[] {
  // 线上帧可能只带一侧（休市的源、只给买盘的上游）；在帧回调里抛错会连订阅一起断掉。
  const asks = Array.isArray(data.asks) ? data.asks : [];
  const bids = Array.isArray(data.bids) ? data.bids : [];
  return [
    ...asks.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'ask' as const })),
    ...bids.map((level) => ({ price: String(level.price), qty: String(level.volume), side: 'bid' as const })),
  ];
}

/** ticket 要的两个盘口接缝：首屏一次快照 + 后续推送。 */
export interface BookFeed {
  readonly loadBook: (venue: string, instrument: string, market: string) => Promise<readonly OrderBookLevel[]>;
  readonly subscribeBook: (venue: string, instrument: string, market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
}

/**
 * 造一组盘口读取。
 *
 * 首屏与推送必须是**同一条查询**：Hub 按 `(venue, symbol …)` 收成同一个 topic，
 * 两条不同的查询会各建一份上游，而首屏那条失败时票据只能看到空数组。
 *
 * 首帧等不到时返回空数组（票据画空态），但推送订阅不撤 —— 迟到的那一帧仍会补上。
 * @param stream - 页面唯一的行情面；测试可注入替身。
 * @param firstFrameTimeoutMs - 首屏上限；缺省 10s。
 * @returns ticket 的 `loadBook` / `subscribeBook`。
 */
export interface MarketFactTicker {
  readonly last?: number;
  readonly bid?: number;
  readonly ask?: number;
  readonly changePct?: number;
}

export interface MarketFactMarkPrice {
  readonly markPrice: number;
  readonly indexPrice?: number;
}

export interface MarketFactFundingRate {
  readonly fundingRate: number;
  readonly nextFundingTime?: number;
}

export interface MarketFactsFeed {
  readonly subscribeTicker: (venue: string, instrument: string, market: string, onTick: (tick: MarketFactTicker) => void) => () => void;
  readonly subscribeMarkPrice: (venue: string, instrument: string, market: string, onPrice: (price: MarketFactMarkPrice) => void) => () => void;
  readonly subscribeFundingRate: (venue: string, instrument: string, market: string, onRate: (rate: MarketFactFundingRate) => void) => () => void;
}

/**
 * 票据需要的最新价 / 标记价 / 资金费率。
 *
 * 三条都走页面唯一的 mux 连接；空实现（没有 mux）让回调永远不来，票据画 `—`，
 * 不轮询，也不自己开 socket。
 * @param stream - 页面行情面。
 * @returns 三个订阅函数。
 */
export function createMarketFactsFeed(
  stream: Pick<MarketStream, 'subscribeTicker' | 'subscribeMarkPrice' | 'subscribeFundingRate'>,
): MarketFactsFeed {
  return {
    subscribeTicker: (venue, instrument, market, onTick) =>
      stream.subscribeTicker(
        pushQueryOf(venue, instrument, market),
        (tick) => onTick({
          ...(tick.last === undefined ? {} : { last: tick.last }),
          ...(tick.bid === undefined ? {} : { bid: tick.bid }),
          ...(tick.ask === undefined ? {} : { ask: tick.ask }),
          ...(tick.changePct === undefined ? {} : { changePct: tick.changePct }),
        }),
        () => { /* 保留上一帧；Hub 会在同一 topic 上重连 */ },
      ),
    subscribeMarkPrice: (venue, instrument, market, onPrice) =>
      stream.subscribeMarkPrice(
        pushQueryOf(venue, instrument, market),
        (price) => onPrice({
          markPrice: price.markPrice,
          ...(price.indexPrice === undefined ? {} : { indexPrice: price.indexPrice }),
        }),
        () => { /* 同上 */ },
      ),
    subscribeFundingRate: (venue, instrument, market, onRate) =>
      stream.subscribeFundingRate(
        pushQueryOf(venue, instrument, market),
        (rate) => onRate({
          fundingRate: rate.fundingRate,
          ...(rate.nextFundingTime === undefined ? {} : { nextFundingTime: rate.nextFundingTime }),
        }),
        () => { /* 同上 */ },
      ),
  };
}

export function createBookFeed(stream: Pick<MarketStream, 'subscribeBook'>, firstFrameTimeoutMs = BOOK_FIRST_TIMEOUT_MS): BookFeed {
  const loadBook = (venue: string, instrument: string, market: string): Promise<readonly OrderBookLevel[]> => new Promise((resolve) => {
    let settled = false;
    let off: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (levels: readonly OrderBookLevel[]): void => {
      if (settled) return;
      settled = true;
      off?.();
      if (timer !== undefined) clearTimeout(timer);
      resolve(levels);
    };
    off = stream.subscribeBook(
      bookQueryOf(venue, instrument, market),
      (book) => finish(depthLevelsOf(book)),
      () => finish([]),
    );
    if (settled) off();
    timer = setTimeout(() => { finish([]); }, firstFrameTimeoutMs);
  });

  const subscribeBook = (venue: string, instrument: string, market: string, onLevels: (levels: readonly OrderBookLevel[]) => void): (() => void) =>
    stream.subscribeBook(
      bookQueryOf(venue, instrument, market),
      (book) => onLevels(depthLevelsOf(book)),
      () => { /* 保留上一份；Hub 会在同一 topic 上重连并回放 last */ },
    );

  return { loadBook, subscribeBook };
}
