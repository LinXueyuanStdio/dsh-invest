/**
 * 执行会话盘口：`orderbook` 通道的查询与 `DepthSnapshot` → ticket 的档位。
 *
 * 取数走 market 的 `orderbook` 通道；这里不猜价格，空盘口返回空数组。
 */

import type { OrderBookLevel } from 'dsh-invest-executor-ticket';
import type { DepthSnapshot } from '../shared/detail.ts';
import { marketOfKey } from '../shared/invest/identity.ts';
import type { BookQuery } from './stream-types.ts';
import type { MarketStream } from './chart/market-stream.ts';
import { marketIdentityOfTicker, type VenueMarketIdentity } from './chart/venue-market.ts';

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
 * 市场身份按两级取：ticker 自带的市场键前缀（`linear-usdt:` / `inverse-btc:`）优先，
 * 其次执行器自带的 `marketType`。**不能缺这一级**：长桥的 stream 只声明 `stock`、
 * Polymarket 只声明 `prediction`，而客户端缺省是 `spot` —— ticker 没有市场键时，
 * 订阅在宿主能力检查那一行就被判 `not-covered`，盘口永远空着。
 */
export function bookQueryOf(venue: string, instrument: string, market?: string): BookQuery {
  const identity = marketIdentityOfTicker(instrument) ?? marketIdentityOfHint(market);
  return {
    venue,
    ticker: instrument,
    ...(identity === undefined ? {} : { family: identity.family }),
    ...(identity?.contract === undefined ? {} : { contract: identity.contract }),
  };
}

/**
 * 市场身份提示 → `family` / `contract`。
 *
 * 正常路径给的是 `ExecutorView.marketType`（`spot` / `linear-usdt` / `stock`…），
 * 老会话没有这个字段时票据退回 `model.kind`；`hk` / `ashare` 是品种叫法，行情面
 * 统一叫 `stock`。`perp` 这类只说了家族、没说合约条款的，这里**不猜合约**：留给
 * provider 从 ticker 的结算段推导。
 */
function marketIdentityOfHint(hint: string | undefined): VenueMarketIdentity | undefined {
  const value = (hint ?? '').trim().toLowerCase();
  if (value === '') return undefined;
  return marketOfKey(value === 'hk' || value === 'ashare' ? 'stock' : value);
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
