/**
 * paper 撮合的**线上**行情面。
 *
 * paper 的成交价必须是交易所此刻的价格。湖里那份是下载好的历史：它的最后一根
 * 可能停在下单前的几分钟甚至几天，拿它撮合会把成交价算成历史价（旧实现正是
 * 这么做的）。这里只给 `HostFeed` 一个 `online: true` 的查询，明确跳过冷段与
 * 落盘回退；拿不到新鲜 bar 就返回 undefined，由执行器回落委托参考价。
 *
 * 本地价格只属于 replay（冻结窗口的回放）；两者的边界由这一层表达，不靠调用方
 * 自觉。
 *
 * @module dsh-invest/host/trading/paper-online
 */

import type { FeedBar, FeedQuery, FeedResult, HostFeed, Venue, VenueSymbol } from '../feed/index.ts';
import { VELA_TIMEFRAMES, velaTimeframe, type Timeframe } from '../../shared/invest/timeframe.ts';
import { normalizeVenueClock, type VenueClock } from '../../shared/venue-clock.ts';
import { nextOpenAt, openWindows } from '../../shared/venue-session.ts';
import type { PaperBar, PaperBarQuery, PaperInstrument, PaperInstrumentQuery, PaperMarketRef, PaperMarketSession } from './executors.ts';

/** 这里真正用到的宿主行情面；测试替身只需要这三个成员。 */
export type PaperOnlineFeed = Pick<HostFeed, 'bars'> & {
  readonly venues?: readonly Venue[];
  readonly symbolInfo?: (venue: string, ticker: string, market?: string) => Promise<VenueSymbol>;
};

/**
 * 线上 ticker。
 *
 * 交易面交给 `PaperMarketRef` 的 ticker 已经是源侧写法；只有 ccxt 这类把
 * `BTC/USDT` 编成路径段的源会带 `%2F`（湖的 symbol 约束）。线上读用统一写法，
 * 所以这里解一次编码。解不开的串（真的含 `%`）原样交给上游，不猜。
 * @param raw - 结构化的交易面 ticker。
 * @returns 线上行情面认的 ticker。
 */
export function onlinePaperTickerOf(raw: string): string {
  const ticker = raw.trim();
  if (!ticker.includes('%')) return ticker;
  try {
    return decodeURIComponent(ticker);
  } catch {
    return ticker;
  }
}

/**
 * 这次 paper 读用哪个周期。
 *
 * 执行器钉了周期（日线变体是 `1d`）就用它；否则取 venue 声明里**最细**的那一档。
 * 旧实现取湖里「最新的一条序列」，而湖装了什么周期取决于下载过什么——同一台
 * 机器上有没有下载任务会改变撮合粒度。线上读按数据源自己的周期表选，不再受
 * 本地文件影响。
 * @param feed - 宿主行情面（拿 venue 的周期表）。
 * @param query - paper 的读查询。
 * @returns Vela 周期写法；venue 不认识或没有周期时 undefined。
 */
export function paperOnlineTimeframeOf(
  feed: Pick<PaperOnlineFeed, 'venues'>,
  query: Pick<PaperBarQuery, 'venue' | 'timeframe'>,
): string | undefined {
  if (query.timeframe !== undefined) return velaTimeframe(query.timeframe as Timeframe) ?? query.timeframe;
  const venue = feed.venues?.find((entry) => entry.id === query.venue);
  if (venue === undefined) return undefined;
  return VELA_TIMEFRAMES.find((timeframe) => venue.timeframes.includes(timeframe));
}

/** 线上给的一根 bar → paper 的形状；坏价当没有数据。 */
function toPaperBar(bars: readonly FeedBar[]): PaperBar | undefined {
  const bar = bars.at(-1);
  if (bar === undefined) return undefined;
  if (!Number.isFinite(bar.close) || bar.close <= 0) return undefined;
  const previous = bars.at(-2);
  return {
    at: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(previous === undefined || !Number.isFinite(previous.close) || previous.close <= 0
      ? {}
      : { prevClose: previous.close }),
  };
}

/**
 * 合并两个来源的标的规格。
 *
 * 线上 `symbolInfo` 只给得出 `tickSize` / `name`；湖的 `instrument.json` 还能给
 * `stepSize` / `minQty` / `minNotional` / `contractSize`。两边都保留、线上覆盖
 * 同名静态字段：能线上拿到的就以线上为准，拿不到的仍用湖，不因为一个来源缺字段
 * 就整份丢掉。
 * @param local - 湖里的规格。
 * @param online - 线上目录能给的规格。
 * @returns 合并后的规格；两边都没有时 undefined。
 */
export function mergePaperInstrument(
  local: PaperInstrument | undefined,
  online: PaperInstrument | undefined,
): PaperInstrument | undefined {
  if (local === undefined) return online;
  if (online === undefined) return local;
  return {
    ...local,
    ...(online.tickSize === undefined ? {} : { tickSize: online.tickSize }),
    ...(online.name === undefined ? {} : { name: online.name }),
  };
}

/**
 * 读 paper 撮合要用的最后一根线上 bar。
 *
 * `limit: 2` 是为了拿到「昨收」；成交判定只需要最后一根。失败由调用方折成
 * 「没有行情」，这里不吞异常以外的恢复：`stale` 是**旧数据**，不是线上价，
 * 必须当没有。
 * @param feed - 宿主行情面。
 * @param query - paper 的结构化身份与可选周期。
 * @returns 最后一根 bar；读不到新鲜数据时 undefined。
 */
export async function onlinePaperBarOf(
  feed: PaperOnlineFeed,
  query: PaperBarQuery,
): Promise<PaperBar | undefined> {
  const timeframe = paperOnlineTimeframeOf(feed, query);
  if (timeframe === undefined) return undefined;
  const request: FeedQuery = {
    venue: query.venue,
    ticker: onlinePaperTickerOf(query.ticker),
    market: query.marketType,
    timeframe,
    limit: 2,
    online: true,
  };
  const result: FeedResult = await feed.bars(request);
  if (result.stale === true) return undefined;
  return toPaperBar(result.bars);
}

/**
 * 线上能拿到的标的静态规格。
 *
 * 只有 `mintick`（最小价格变动）与展示名；`stepSize` / `minNotional` /
 * `contractSize` 这些交易所过滤器字段不在行情面里，仍由湖的 `instrument.json`
 * 提供。所以它只是**湖没有时的补位**，不是完整替代。
 * @param feed - 宿主行情面。
 * @param query - 结构化身份。
 * @returns 能补的字段；行情面答不了时 undefined。
 */
export async function onlinePaperInstrumentOf(
  feed: Pick<PaperOnlineFeed, 'symbolInfo'>,
  query: PaperInstrumentQuery,
): Promise<PaperInstrument | undefined> {
  if (feed.symbolInfo === undefined) return undefined;
  const info = await feed.symbolInfo(query.venue, onlinePaperTickerOf(query.ticker), query.marketType);
  const tickSize = info.mintick;
  return {
    ...(tickSize !== undefined && Number.isFinite(tickSize) && tickSize > 0 ? { tickSize } : {}),
    ...(info.description === undefined || info.description === '' ? {} : { name: info.description }),
  };
}

/**
 * 这个标的所在市场当前的交易时段。
 *
 * 只读 venue 声明里的时钟（时区、时段、节假日），不打上游。闭市时 paper 引擎
 * 不能用最后一根旧 bar 撮合；市价单要拒绝，限价单要挂到下一交易时段。
 * @param feed - 宿主行情面（拿 venue 时钟）。
 * @param query - 结构化身份。
 * @param at - 当前时刻（epoch 毫秒）。
 * @returns 开/闭市与下一次开盘；连续市场返回 undefined。
 */
export function onlinePaperSessionOf(
  feed: Pick<PaperOnlineFeed, 'venues'>,
  query: PaperMarketRef,
  at: number,
): PaperMarketSession | undefined {
  const clock: VenueClock | undefined = onlinePaperClockOf(feed, query);
  if (clock === undefined) return undefined;
  if (openWindows(clock, { from: at, to: at + 1 }, 'regular').length > 0) return { open: true };
  const next = nextOpenAt(clock, at);
  return { open: false, ...(next === undefined ? {} : { nextOpenAt: next }) };
}

/**
 * 标的时钟：标的级 `clockOf` 优先，其次 venue 级。
 * @param feed - 宿主行情面。
 * @param query - 结构化身份。
 * @returns 规整后的时钟；没有/非法时 undefined（按连续市场处理）。
 */
function onlinePaperClockOf(
  feed: Pick<PaperOnlineFeed, 'venues'>,
  query: PaperMarketRef,
): VenueClock | undefined {
  const venue = feed.venues?.find((entry) => entry.id === query.venue);
  if (venue === undefined) return undefined;
  let resolved = venue.clock;
  if (venue.clockOf !== undefined) {
    try {
      resolved = venue.clockOf(onlinePaperTickerOf(query.ticker)) ?? resolved;
    } catch {
      // 外部 clockOf 抛错只让这个标的退回 venue 级时钟。
    }
  }
  return normalizeVenueClock(resolved);
}
