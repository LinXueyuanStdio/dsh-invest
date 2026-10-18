/**
 * 自选的真实行情来源:instrumentId → venue/ticker → HostFeed → quote。
 *
 * 所有上游都是注入的:`read`/`feed` 是替身,所以「日线两根算前收」「小时线只做
 * 分时」「单只失败不拖垮整批」都能被逐条钉住,而测试不碰网络。
 */

import { homedir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import {
  FEED_QUOTE_SOURCE_ID,
  createFeedQuoteSource,
  parseInstrument,
} from '../../../src/host/watchlist/feed-quotes.ts';
import type { FeedQuery, FeedResult, HostFeed } from '../../../src/host/feed/index.ts';
import type { InvestSettings } from '../../../src/shared/settings.ts';

/** 两根日线 + 48 根小时线的假 feed。 */
function makeFeed(options: {
  readonly failVenues?: readonly string[];
  readonly failHourly?: boolean;
  readonly asOf?: number;
  readonly emptyDaily?: boolean;
  readonly calls?: FeedQuery[];
} = {}): HostFeed {
  const calls = options.calls ?? [];
  return {
    async bars(query: FeedQuery): Promise<FeedResult> {
      calls.push(query);
      if ((options.failVenues ?? []).includes(query.venue)) {
        throw new Error(`没有这个 venue:${query.venue}`);
      }
      const asOf = options.asOf ?? 1_700_000_000_000;
      if (query.timeframe === 'D') {
        return {
          asOf,
          bars: options.emptyDaily === true ? [] : [
            { time: 1, open: 90, high: 100, low: 89, close: 100 },
            { time: 2, open: 100, high: 112, low: 99, close: 110 },
          ],
        };
      }
      if (options.failHourly === true) throw new Error('小时线挂了');
      return {
        asOf,
        bars: Array.from({ length: 48 }, (_, index) => ({
          time: index,
          open: 100 + index,
          high: 101 + index,
          low: 99 + index,
          close: 100 + index,
        })),
      };
    },
  };
}

/** 造一个运行时替身。 */
function makeRuntime(options: {
  readonly activeProvider?: string;
  readonly feed?: HostFeed;
  readonly settings?: Partial<InvestSettings>;
} = {}) {
  const seen: Array<{ kind: 'read' | 'feed'; cwd: string }> = [];
  const feed = options.feed ?? makeFeed();
  return {
    seen,
    runtime: {
      async read(hints: { cwd?: string }): Promise<InvestSettings> {
        seen.push({ kind: 'read', cwd: hints.cwd ?? '' });
        return { ...(options.settings ?? {}), activeProvider: options.activeProvider ?? 'binance' } as InvestSettings;
      },
      async feed(hints: { cwd?: string }): Promise<HostFeed> {
        seen.push({ kind: 'feed', cwd: hints.cwd ?? '' });
        return feed;
      },
    },
  };
}

const scope = { kind: 'workspace' as const, workspace: '/tmp/w' };

describe('instrumentId 解析', () => {
  it('venue:ticker / 图表写法 / 裸 ticker', () => {
    expect(parseInstrument('binance:BTCUSDT', 'coinbase')).toEqual({ venue: 'binance', ticker: 'BTCUSDT' });
    expect(parseInstrument('BINANCE.HOST:BTCUSDT', 'coinbase')).toEqual({ venue: 'binance', ticker: 'BTCUSDT' });
    expect(parseInstrument('direct:coinbase:btc-usd'.replace('direct:', ''), 'binance'))
      .toEqual({ venue: 'coinbase', ticker: 'BTC-USD' });
    expect(parseInstrument('BTCUSDT', 'coinbase')).toEqual({ venue: 'coinbase', ticker: 'BTCUSDT' });
    expect(parseInstrument('   ', 'binance')).toBeUndefined();
    expect(parseInstrument('binance:', 'binance')).toBeUndefined();
    expect(parseInstrument(':BTC', 'binance')).toBeUndefined();
  });
});

describe('真实行情', () => {
  it('日线两根算价/前收/涨跌;小时线做 spark;元数据完整', async () => {
    const feed = makeFeed({ asOf: 1_000 });
    const { runtime, seen } = makeRuntime({ feed });
    const source = createFeedQuoteSource({ runtime, now: () => 2_000 });
    expect(source.id).toBe(FEED_QUOTE_SOURCE_ID);
    const quotes = await source.quote({ scope, instrumentIds: ['binance:BTCUSDT'] as never });
    expect(quotes).toHaveLength(1);
    const quote = quotes[0]!;
    expect(quote).toMatchObject({
      instrumentId: 'binance:BTCUSDT',
      code: 'BTCUSDT',
      name: 'BTCUSDT',
      market: 'BINANCE',
      price: 110,
      prevClose: 100,
      pct: 10,
      chg: 10,
      providerId: 'dsh-invest:feed',
      asOf: 1_000,
      fetchedAt: 2_000,
      stale: false,
    });
    expect(quote.spark).toHaveLength(48);
    expect(quote.spark?.at(-1)).toBe(147);
    expect(seen[0]).toEqual({ kind: 'read', cwd: '/tmp/w' });
    expect(seen[1]).toEqual({ kind: 'feed', cwd: '/tmp/w' });
  });

  it('裸 ticker 用 settings.activeProvider 补 venue', async () => {
    const calls: FeedQuery[] = [];
    const { runtime } = makeRuntime({ activeProvider: 'coinbase', feed: makeFeed({ calls }) });
    const source = createFeedQuoteSource({ runtime });
    const quotes = await source.quote({ scope, instrumentIds: ['BTC-USD'] as never });
    expect(quotes[0]?.instrumentId).toBe('BTC-USD');
    expect(calls[0]).toMatchObject({ venue: 'coinbase', ticker: 'BTC-USD' });
  });

  it('小时线失败:报价保留,spark 缺席', async () => {
    const { runtime } = makeRuntime({ feed: makeFeed({ failHourly: true }) });
    const warn = vi.fn();
    const source = createFeedQuoteSource({ runtime, warn });
    const quotes = await source.quote({ scope, instrumentIds: ['binance:BTCUSDT'] as never });
    expect(quotes[0]?.price).toBe(110);
    expect(quotes[0]?.spark).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('单只失败不拖垮整批;全部失败才抛', async () => {
    const { runtime } = makeRuntime({ feed: makeFeed({ failVenues: ['cn'] }) });
    const source = createFeedQuoteSource({ runtime });
    const partial = await source.quote({
      scope,
      instrumentIds: ['binance:BTCUSDT', 'cn:600519'] as never,
    });
    expect(partial).toHaveLength(1);
    await expect(source.quote({ scope, instrumentIds: ['cn:600519'] as never }))
      .rejects.toThrow('cn');
  });

  it('空日线 / 非法 id / 空 ids', async () => {
    const { runtime } = makeRuntime({ feed: makeFeed({ emptyDaily: true }) });
    const source = createFeedQuoteSource({ runtime });
    expect(await source.quote({ scope, instrumentIds: [] })).toEqual([]);
    await expect(source.quote({ scope, instrumentIds: ['binance:BTCUSDT'] as never }))
      .rejects.toThrow('没有日线数据');
    const good = makeRuntime();
    await expect(createFeedQuoteSource({ runtime: good.runtime }).quote({
      scope,
      instrumentIds: ['binance:'] as never,
    })).rejects.toThrow('instrumentId 不合法');
  });

  it('全局作用域用 ~ 下的设置;asOf 太旧标 stale', async () => {
    const { runtime, seen } = makeRuntime({ feed: makeFeed({ asOf: 1_000 }) });
    const source = createFeedQuoteSource({ runtime, now: () => 1_000 + 11 * 60_000 });
    const quotes = await source.quote({
      scope: { kind: 'global' },
      instrumentIds: ['binance:BTCUSDT'] as never,
    });
    expect(seen[0]?.cwd).toBe(homedir());
    expect(quotes[0]?.stale).toBe(true);
  });

  it('设置读失败仍试默认 venue', async () => {
    const feed = makeFeed();
    const source = createFeedQuoteSource({
      runtime: {
        async read() { throw new Error('settings unreadable'); },
        async feed() { return feed; },
      },
    });
    const quotes = await source.quote({ scope, instrumentIds: ['BTCUSDT'] as never });
    expect(quotes[0]?.instrumentId).toBe('BTCUSDT');
  });
});
