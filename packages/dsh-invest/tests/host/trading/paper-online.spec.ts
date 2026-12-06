/**
 * paper 撮合的线上行情面：周期选择、ticker 解码、stale 拒绝与 instrument 补位。
 *
 * @module tests/host/trading/paper-online
 */

import { describe, expect, it } from 'vitest';
import {
  onlinePaperBarOf,
  onlinePaperInstrumentOf,
  onlinePaperTickerOf,
  paperOnlineTimeframeOf,
  type PaperOnlineFeed,
} from '../../../src/host/trading/paper-online.ts';
import type { FeedQuery, HostFeed, Venue } from '../../../src/host/feed/index.ts';

const VENUE = {
  id: 'binance',
  provider: 'binance',
  timeframes: ['1', '5', '60', 'D'],
  maxLimit: 1000,
  notCoveredStatus: [],
} as unknown as Venue;

/** 只实现 paper 线上面用得到的成员。 */
function feedOf(options: {
  readonly venues?: readonly Venue[];
  readonly bars?: (query: FeedQuery) => Promise<Awaited<ReturnType<HostFeed['bars']>>>;
  readonly symbolInfo?: PaperOnlineFeed['symbolInfo'];
}): PaperOnlineFeed {
  return {
    venues: options.venues ?? [VENUE],
    bars: options.bars ?? (async () => ({ bars: [], asOf: 0 })),
    ...(options.symbolInfo === undefined ? {} : { symbolInfo: options.symbolInfo }),
  } as PaperOnlineFeed;
}

const BASE = {
  venue: 'binance',
  marketType: 'spot',
  exchange: 'binance',
  ticker: 'BTCUSDT',
};

describe('paper online market', () => {
  it('没钉周期时取 venue 声明里最细的一档，并显式要求线上价', async () => {
    const seen: FeedQuery[] = [];
    const feed = feedOf({
      bars: async (query) => {
        seen.push(query);
        return {
          bars: [
            { time: 60_000, open: 1, high: 2, low: 1, close: 1.5 },
            { time: 120_000, open: 1.5, high: 3, low: 1.4, close: 2.5 },
          ],
          asOf: 120_000,
        };
      },
    });
    const bar = await onlinePaperBarOf(feed, BASE);
    expect(seen).toEqual([{
      venue: 'binance', ticker: 'BTCUSDT', market: 'spot',
      timeframe: '1', limit: 2, online: true,
    }]);
    expect(bar).toEqual({
      at: 120_000, open: 1.5, high: 3, low: 1.4, close: 2.5, prevClose: 1.5,
    });
  });

  it('钉住的契约周期翻成 Vela 写法（日线变体是 1d → D）', async () => {
    const seen: FeedQuery[] = [];
    const feed = feedOf({
      bars: async (query) => {
        seen.push(query);
        return { bars: [{ time: 0, open: 1, high: 1, low: 1, close: 1 }], asOf: 1 };
      },
    });
    await onlinePaperBarOf(feed, { ...BASE, timeframe: '1d' });
    expect(seen[0]?.timeframe).toBe('D');
  });

  it('stale 的落盘回退不是线上价，按没有数据处理', async () => {
    const feed = feedOf({
      bars: async () => ({
        bars: [{ time: 0, open: 1, high: 1, low: 1, close: 1 }],
        asOf: 0,
        stale: true,
      }),
    });
    await expect(onlinePaperBarOf(feed, BASE)).resolves.toBeUndefined();
  });

  it('venue 不在行情面里时返回 undefined（不猜周期）', async () => {
    const feed = feedOf({ venues: [] });
    await expect(onlinePaperBarOf(feed, BASE)).resolves.toBeUndefined();
  });

  it('ccxt 的湖编码 ticker 只在线上读时解码', async () => {
    expect(onlinePaperTickerOf('BTC%2FUSDT')).toBe('BTC/USDT');
    expect(onlinePaperTickerOf('BTCUSDT')).toBe('BTCUSDT');
    expect(onlinePaperTickerOf('100%')).toBe('100%');
    expect(paperOnlineTimeframeOf({ venues: [VENUE] }, { venue: 'binance' })).toBe('1');
  });

  it('instrument 从线上目录补 mintick 与名字；没有目录时 undefined', async () => {
    const feed = feedOf({
      symbolInfo: async (venue, ticker, market) => {
        expect([venue, ticker, market]).toEqual(['binance', 'BTCUSDT', 'spot']);
        return { ticker: 'BTCUSDT', mintick: 0.01, description: 'BTC / USDT' };
      },
    });
    await expect(onlinePaperInstrumentOf(feed, BASE)).resolves.toEqual({
      tickSize: 0.01,
      name: 'BTC / USDT',
    });
    await expect(onlinePaperInstrumentOf(feedOf({}), BASE)).resolves.toBeUndefined();
  });
});
