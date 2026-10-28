/**
 * HostFeed 与三个 venue 的单测。
 *
 * 上游是**注入的** `fetchJson`,所以这一层不碰网络:缓存/单飞/错误映射的每条
 * 不变量都能逐条钉住。测试同时直接调用 venue 的 `request`/`parse` —— 它们是
 * 纯函数,而 URL 拼错或列序读反都属于「不报错、只是数字属于另一根 K 线」的那类
 * 故障,必须在这里拦下。
 * @module tests/host/feed/feed
 */

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  BINANCE,
  BINANCE_FUTURES,
  COINBASE,
  HYPERLIQUID,
  VENUES,
  createFetchJson,
  createHostFeed,
  type FeedQuery,
  type FeedResult,
  type FetchJson,
} from '../../../src/host/feed/index.ts';
import { createBarsDiskCache } from '../../../src/host/feed/bars-cache.ts';
import { binanceVenue } from '../../../src/host/feed/venues.ts';

/** 一次上游调用的记录。 */
interface Call {
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
}

/** 一句话把 feed 造出来,并把上游调用收集起来。 */
function makeFeed(options: {
  readonly handler?: (url: string, init?: Call['init']) => Promise<{ status: number; body: unknown }>;
  readonly capacity?: number;
  readonly now?: number | (() => number);
} = {}): { feed: ReturnType<typeof createHostFeed>; calls: Call[] } {
  const calls: Call[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    if (options.handler === undefined) {
      return { status: 200, body: [[1_600_000_000_000, '1', '2', '0.5', '1.5', '100']] };
    }
    return options.handler(url, init);
  };
  const clock = options.now;
  const feed = createHostFeed({
    fetchJson,
    ...(options.capacity === undefined ? {} : { capacity: options.capacity }),
    now: () => (typeof clock === 'function' ? clock() : (clock ?? 1_700_000_000_000)),
  });
  return { feed, calls };
}

/** 一个固定的查询:窗口显式给出,免得默认窗口把缓存键变得不可预测。 */
function query(patch: Partial<FeedQuery> = {}): FeedQuery {
  return {
    venue: 'binance',
    ticker: 'BTCUSDT',
    timeframe: '60',
    from: 1_600_000_000_000,
    to: 1_600_100_000_000,
    limit: 300,
    ...patch,
  };
}

/** 一个能解析的 Binance 行。 */
function kline(time: number, close: string | number = '1.5'): unknown[] {
  return [time, '1', '2', '0.5', String(close), '100'];
}

/** 取 URL 的查询参数。 */
function paramsOf(url: string): URLSearchParams {
  return new URL(url).searchParams;
}

describe('venue 元数据', () => {
  it('三个 venue 的 id 与 Vela provider 名一致', () => {
    expect(BINANCE.id).toBe('binance');
    expect(BINANCE.provider).toBe('binance');
    expect(COINBASE.id).toBe('coinbase');
    expect(COINBASE.provider).toBe('coinbase');
    expect(HYPERLIQUID.id).toBe('hyperliquid');
    expect(HYPERLIQUID.provider).toBe('hyperliquid');
    expect(VENUES.map((venue) => venue.id)).toEqual(['binance', 'coinbase', 'hyperliquid']);
  });

  it('timeframes 是 Vela 的规范字符串', () => {
    expect(BINANCE.timeframes).toContain('60');
    expect(BINANCE.timeframes).toContain('D');
    expect(COINBASE.timeframes).toEqual(['1', '5', '15', '60', '360', 'D']);
    expect(HYPERLIQUID.timeframes).toContain('240');
  });
});

describe('venue 请求构造', () => {
  it('BINANCE:把 Vela 周期映射成 interval,并带上 startTime/endTime', () => {
    const request = BINANCE.request({
      ticker: 'BTCUSDT',
      timeframe: '240',
      from: 1_600_000_000_000,
      to: 1_600_100_000_000,
      limit: 200,
    });
    const url = new URL(request.url);
    expect(url.origin).toBe('https://data-api.binance.vision');
    expect(url.pathname).toBe('/api/v3/klines');
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(url.searchParams.get('interval')).toBe('4h');
    expect(url.searchParams.get('limit')).toBe('200');
    expect(url.searchParams.get('startTime')).toBe('1600000000000');
    expect(url.searchParams.get('endTime')).toBe('1600100000000');
    expect(request.init).toBeUndefined();
  });

  it('COINBASE:period 转成秒级 granularity,时间转 ISO', () => {
    const request = COINBASE.request({
      ticker: 'BTC-USD',
      timeframe: '60',
      from: 1_600_000_000_000,
      to: 1_600_100_000_000,
      limit: 300,
    });
    const url = new URL(request.url);
    expect(url.origin).toBe('https://api.exchange.coinbase.com');
    expect(url.pathname).toBe('/products/BTC-USD/candles');
    // Vela 的 '60' 是 60 分钟,Coinbase 要 3600 秒 —— 不是 60 秒。
    expect(url.searchParams.get('granularity')).toBe('3600');
    expect(url.searchParams.get('start')).toBe(new Date(1_600_000_000_000).toISOString());
    expect(url.searchParams.get('end')).toBe(new Date(1_600_100_000_000).toISOString());
  });

  it('HYPERLIQUID:POST candleSnapshot,interval 用 Vela 名', () => {
    const request = HYPERLIQUID.request({
      ticker: 'BTC',
      timeframe: '240',
      from: 1_600_000_000_000,
      to: 1_600_100_000_000,
      limit: 300,
    });
    expect(request.url).toBe('https://api.hyperliquid.xyz/info');
    expect(request.init?.method).toBe('POST');
    expect(request.init?.headers?.['content-type']).toBe('application/json');
    expect(JSON.parse(request.init?.body ?? '{}')).toEqual({
      type: 'candleSnapshot',
      req: { coin: 'BTC', interval: '4h', startTime: 1_600_000_000_000, endTime: 1_600_100_000_000 },
    });
  });
});

describe('venue 解析', () => {
  it('BINANCE:字符串数字转成 number,时间戳原样(毫秒)', () => {
    expect(BINANCE.parse([kline(1_600_000_000_000, '1.5')])).toEqual([{
      time: 1_600_000_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 100,
    }]);
  });

  it('BINANCE:有第 8 列时读出真实计价成交额', () => {
    const row = [...kline(1_600_000_000_000), 1_600_000_059_999, '1234.5', 7, '600', '700', '0'];
    expect(BINANCE.parse([row])[0]?.quoteVolume).toBe(1_234.5);
  });

  it('COINBASE:秒转毫秒,并统一升序', () => {
    const bars = COINBASE.parse([
      [1_600_000_120, 0.5, 2, 1, 1.5, 100],
      [1_600_000_060, 0.5, 2, 1, 1.4, 90],
    ]);
    expect(bars.map((bar) => bar.time)).toEqual([1_600_000_060_000, 1_600_000_120_000]);
    expect(bars[0]?.close).toBe(1.4);
  });

  it('HYPERLIQUID:对象字段 t/o/h/l/c/v', () => {
    expect(HYPERLIQUID.parse([
      { t: 1_600_000_000_000, o: '1', h: '2', l: '0.5', c: '1.5', v: '100' },
    ])).toEqual([{
      time: 1_600_000_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 100,
    }]);
  });

  it('响应不是数组 / 行不是数组 / 字段不是数字都抛错', () => {
    expect(() => BINANCE.parse({})).toThrow();
    expect(() => BINANCE.parse([1])).toThrow();
    expect(() => BINANCE.parse([['not-a-number', 1, 2, 0.5, 1.5, 100]])).toThrow();
    expect(() => HYPERLIQUID.parse([[]])).toThrow();
    expect(() => COINBASE.parse([['t', 1, 2, 0.5, 1.5, 100]])).toThrow();
  });

  it('null / 空串 / 布尔 / 数组字段抛错,不把 0 当价格', () => {
    for (const bad of [null, '', false, []]) {
      expect(() => BINANCE.parse([[1, bad, '2', '0.5', '1.5', '100']]), String(bad)).toThrow();
    }
  });
});

describe('venue 标的枚举', () => {
  it('BINANCE 现货:只留 TRADING,description 是 BASE / QUOTE', () => {
    expect(BINANCE.symbolsRequest?.().url).toBe('https://data-api.binance.vision/api/v3/exchangeInfo');
    expect(BINANCE.parseSymbols?.({
      symbols: [
        { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'OLDUSDT', status: 'BREAK', baseAsset: 'OLD', quoteAsset: 'USDT' },
      ],
    })).toEqual([{ ticker: 'BTCUSDT', description: 'BTC / USDT', type: 'crypto' }]);
  });

  it('BINANCE 永续:走 fapi,只留 PERPETUAL/TRADING,type=futures', () => {
    expect(BINANCE_FUTURES.symbolsRequest?.().url).toBe('https://fapi.binance.com/fapi/v1/exchangeInfo');
    expect(BINANCE_FUTURES.parseSymbols?.({
      symbols: [
        { symbol: 'BTCUSDT', contractType: 'PERPETUAL', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'BTCUSDT_240628', contractType: 'CURRENT_QUARTER', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'ETHUSDT', contractType: 'PERPETUAL', status: 'SETTLING', baseAsset: 'ETH', quoteAsset: 'USDT' },
        // 2026 年上的 TradFi 永续(股票/ETF/商品):同一个 fapi 端点,必须能出现在标的表里。
        { symbol: 'AAPLUSDT', contractType: 'TRADIFI_PERPETUAL', status: 'TRADING', baseAsset: 'AAPL', quoteAsset: 'USDT' },
      ],
    })).toEqual([
      { ticker: 'BTCUSDT', description: 'BTC / USDT Perpetual', type: 'futures' },
      { ticker: 'AAPLUSDT', description: 'AAPL / USDT Perpetual', type: 'futures' },
    ]);
  });

  it('COINBASE:online 且未禁用,走 /products', () => {
    expect(COINBASE.symbolsRequest?.().url).toBe('https://api.exchange.coinbase.com/products');
    expect(COINBASE.parseSymbols?.([
      { id: 'BTC-USD', status: 'online', base_currency: 'BTC', quote_currency: 'USD' },
      { id: 'ETH-USD', status: 'online', base_currency: 'ETH', quote_currency: 'USD', trading_disabled: true },
      { id: 'OLD-USD', status: 'delisted', base_currency: 'OLD', quote_currency: 'USD' },
    ])).toEqual([{ ticker: 'BTC-USD', description: 'BTC / USD', type: 'crypto' }]);
  });

  it('HYPERLIQUID:POST meta,跳过 isDelisted', () => {
    const request = HYPERLIQUID.symbolsRequest?.();
    expect(request?.url).toBe('https://api.hyperliquid.xyz/info');
    expect(request?.init?.method).toBe('POST');
    expect(JSON.parse(request?.init?.body ?? '{}')).toEqual({ type: 'meta' });
    expect(HYPERLIQUID.parseSymbols?.({
      universe: [{ name: 'BTC' }, { name: 'OLD', isDelisted: true }],
    })).toEqual([{ ticker: 'BTC', description: 'BTC / USD Perpetual', type: 'futures' }]);
  });

  it('最小价格变动:Binance PRICE_FILTER / Coinbase quote_increment / HL szDecimals', () => {
    const binance = BINANCE.parseSymbols?.({
      symbols: [{
        symbol: 'BTCUSDT',
        status: 'TRADING',
        baseAsset: 'BTC',
        quoteAsset: 'USDT',
        filters: [
          { filterType: 'LOT_SIZE', stepSize: '0.0001' },
          { filterType: 'PRICE_FILTER', tickSize: '0.01000000' },
        ],
      }],
    });
    expect(binance?.[0]?.mintick).toBe(0.01);

    const coinbase = COINBASE.parseSymbols?.([
      { id: 'BTC-USD', status: 'online', base_currency: 'BTC', quote_currency: 'USD', quote_increment: '0.01' },
    ]);
    expect(coinbase?.[0]?.mintick).toBe(0.01);

    const hyperliquid = HYPERLIQUID.parseSymbols?.({ universe: [{ name: 'BTC', szDecimals: 5 }] });
    // 与 Vela 内置 provider 同一公式:10^-(6 - szDecimals)。
    expect(hyperliquid?.[0]?.mintick).toBeCloseTo(0.1, 10);
  });

  it('tick 读不出来只是缺席,不该毁掉整份列表', () => {
    const parsed = BINANCE.parseSymbols?.({
      symbols: [{
        symbol: 'ETHUSDT',
        status: 'TRADING',
        baseAsset: 'ETH',
        quoteAsset: 'USDT',
        filters: [{ filterType: 'PRICE_FILTER', tickSize: 'not-a-number' }],
      }],
    });
    expect(parsed).toEqual([{ ticker: 'ETHUSDT', description: 'ETH / USDT', type: 'crypto' }]);
  });

  it('形状不对/缺字段 → 整份列表作废(抛错,由 HostFeed 折成 upstream-error)', () => {
    expect(() => BINANCE.parseSymbols?.({})).toThrow();
    // 缺 symbol 的 TRADING 行不会被状态过滤掉,它会整份作废 —— 静默丢掉才是坏的。
    expect(() => BINANCE.parseSymbols?.({ symbols: [{ status: 'TRADING' }] })).toThrow();
    expect(() => COINBASE.parseSymbols?.({})).toThrow();
    expect(() => HYPERLIQUID.parseSymbols?.({})).toThrow();
    expect(() => HYPERLIQUID.parseSymbols?.({ universe: [{}] })).toThrow();
  });

});

describe('createHostFeed:缓存与单飞', () => {
  it('同一个 key 连续两次只打一次上游,并返回同一份 asOf', async () => {
    const { feed, calls } = makeFeed({ now: 1_700_000_000_001 });
    const first = await feed.bars(query());
    const second = await feed.bars(query());
    expect(calls).toHaveLength(1);
    expect(second).toEqual(first);
    expect(first.asOf).toBe(1_700_000_000_001);
    expect(first.bars).toHaveLength(1);
  });

  it('并发同一个 key 共享一个 Promise,只打一次上游', async () => {
    let resolveUpstream: (value: { status: number; body: unknown }) => void = () => {};
    const pending = new Promise<{ status: number; body: unknown }>((resolve) => {
      resolveUpstream = resolve;
    });
    const { feed, calls } = makeFeed({ handler: async () => pending });
    const first = feed.bars(query());
    const second = feed.bars(query());
    expect(calls).toHaveLength(1);
    resolveUpstream({ status: 200, body: [kline(1_600_000_000_000)] });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(calls).toHaveLength(1);
  });

  it('不同 key(标的)各打一次', async () => {
    const { feed, calls } = makeFeed();
    await feed.bars(query({ ticker: 'BTCUSDT' }));
    await feed.bars(query({ ticker: 'ETHUSDT' }));
    expect(calls).toHaveLength(2);
  });

  it('只给 limit 的轮询:形成中的那根只在短 TTL 内复用,过期就重拉', async () => {
    let now = 1_700_000_000_000;
    const { feed, calls } = makeFeed({ now: () => now });
    const poll: FeedQuery = { venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', limit: 2 };
    await feed.bars(poll);
    // TTL(1s)内:并发的调用方共享同一次上游。
    await feed.bars(poll);
    expect(calls).toHaveLength(1);
    // 过了 TTL:形成中的那根可能已经变了,必须重拉 —— 否则最新价会冻住一整个周期。
    now += 1_500;
    await feed.bars(poll);
    expect(calls).toHaveLength(2);
    // 跨到下一根 bar:生效窗口换了,自然重拉。
    now += 3_600_000;
    await feed.bars(poll);
    expect(calls).toHaveLength(3);
  });

  it('已收盘的窗口永不重拉(历史不会被"新鲜度"规则搅动)', async () => {
    let now = 1_700_000_000_000;
    const { feed, calls } = makeFeed({ now: () => now });
    // to 比 now 早了好几天:这一段不会有形成中的 bar。
    const history = query({ from: 1_600_000_000_000, to: 1_600_100_000_000 });
    await feed.bars(history);
    now += 86_400_000;
    await feed.bars(history);
    expect(calls).toHaveLength(1);
  });

  it('TTL 可注入:0 表示形成中的那根每次都要新的', async () => {
    let now = 1_700_000_000_000;
    const calls: Call[] = [];
    const feed = createHostFeed({
      fetchJson: async (url) => {
        calls.push({ url });
        return { status: 200, body: [kline(1_600_000_000_000)] };
      },
      now: () => now,
      liveTtlMs: 0,
    });
    const poll: FeedQuery = { venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', limit: 2 };
    await feed.bars(poll);
    now += 1;
    await feed.bars(poll);
    expect(calls).toHaveLength(2);
  });

  it('显式 from/to 原样做键;只改 limit 也会重拉', async () => {
    const { feed, calls } = makeFeed();
    await feed.bars(query());
    await feed.bars(query());
    expect(calls).toHaveLength(1);
    await feed.bars(query({ limit: 200 }));
    expect(calls).toHaveLength(2);
    // 回到原 limit:键与缓存里那条不同,同样重拉。
    await feed.bars(query());
    expect(calls).toHaveLength(3);
  });

  it('缓存返回副本:调用方改 bars 不会污染缓存', async () => {
    const { feed, calls } = makeFeed();
    const first = await feed.bars(query());
    first.bars[0]!.close = 999;
    const second = await feed.bars(query());
    expect(calls).toHaveLength(1);
    expect(second.bars[0]?.close).toBe(1.5);
    second.bars[0]!.close = 777;
    const third = await feed.bars(query());
    expect(third.bars[0]?.close).toBe(1.5);
  });

  it('缺省容量 256:第 257 条序列淘汰第一条', async () => {
    const { feed, calls } = makeFeed();
    for (let index = 0; index < 257; index += 1) {
      await feed.bars(query({ ticker: `T${index}` }));
    }
    expect(calls).toHaveLength(257);
    // 容量窗口里还留着的序列仍然命中。
    await feed.bars(query({ ticker: 'T1' }));
    expect(calls).toHaveLength(257);
    // 最早插入的 T0 已被淘汰:重拉。
    await feed.bars(query({ ticker: 'T0' }));
    expect(calls).toHaveLength(258);
  });

  it('不同窗口会重新拉取并替换缓存,而不是返回更窄的旧窗口', async () => {
    let close = '1';
    const { feed, calls } = makeFeed({
      handler: async () => {
        close = close === '1' ? '2' : '1';
        return { status: 200, body: [kline(1_600_000_000_000, close)] };
      },
    });
    const wide = await feed.bars(query({ from: 1_500_000_000_000 }));
    expect(wide.bars[0]?.close).toBe(2);
    expect(calls).toHaveLength(1);

    const narrow = await feed.bars(query({ from: 1_599_000_000_000 }));
    expect(calls).toHaveLength(2);
    expect(narrow.bars[0]?.close).toBe(1);

    // 同一个窄窗口再读一次:命中刚替换进去的那条。
    await feed.bars(query({ from: 1_599_000_000_000 }));
    expect(calls).toHaveLength(2);

    // 回到宽窗口:窗口不同就必须再拉,不能把窄窗口当答案。
    await feed.bars(query({ from: 1_500_000_000_000 }));
    expect(calls).toHaveLength(3);
  });

  it('容量满时淘汰最久未用:被 get 刷新的那条留下', async () => {
    const { feed, calls } = makeFeed({ capacity: 2 });
    await feed.bars(query({ ticker: 'A' }));
    await feed.bars(query({ ticker: 'B' }));
    await feed.bars(query({ ticker: 'A' })); // 命中,刷新 A
    expect(calls).toHaveLength(2);
    await feed.bars(query({ ticker: 'C' })); // 淘汰 B
    expect(calls).toHaveLength(3);
    await feed.bars(query({ ticker: 'A' })); // 仍在
    expect(calls).toHaveLength(3);
    await feed.bars(query({ ticker: 'B' })); // 重新拉
    expect(calls).toHaveLength(4);
  });
});

describe('createHostFeed:标的列表', () => {
  /** 一份 Binance exchangeInfo 形态的响应。 */
  const EXCHANGE_INFO = {
    symbols: [
      {
        symbol: 'BTCUSDT',
        status: 'TRADING',
        baseAsset: 'BTC',
        quoteAsset: 'USDT',
        filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }],
      },
      { symbol: 'ETHUSDT', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'USDT' },
    ],
  };

  /** 造一个只认 exchangeInfo 的 feed。 */
  function symbolsFeed(options: { status?: number; body?: unknown; now?: () => number } = {}) {
    const calls: string[] = [];
    const feed = createHostFeed({
      fetchJson: async (url) => {
        calls.push(url);
        return { status: options.status ?? 200, body: options.body ?? EXCHANGE_INFO };
      },
      now: options.now ?? (() => 1_700_000_000_000),
    });
    return { feed, calls };
  }

  it('打 exchangeInfo,映射成 {ticker, description, type}', async () => {
    const { feed, calls } = symbolsFeed();
    const result = await feed.symbols('binance');
    expect(calls).toEqual(['https://data-api.binance.vision/api/v3/exchangeInfo']);
    expect(result.symbols).toEqual([
      { ticker: 'BTCUSDT', description: 'BTC / USDT', type: 'crypto', mintick: 0.01 },
      { ticker: 'ETHUSDT', description: 'ETH / USDT', type: 'crypto' },
    ]);
    expect(result.asOf).toBe(1_700_000_000_000);
  });

  it('缓存:两次查询只打一次上游;TTL 过期后重拉', async () => {
    let now = 1_700_000_000_000;
    const { feed, calls } = symbolsFeed({ now: () => now });
    await feed.symbols('binance');
    await feed.symbols('binance');
    expect(calls).toHaveLength(1);
    // 缺省 TTL 一小时:59 分钟内仍然命中,过了就重拉。
    now += 59 * 60_000;
    await feed.symbols('binance');
    expect(calls).toHaveLength(1);
    now += 2 * 60_000;
    await feed.symbols('binance');
    expect(calls).toHaveLength(2);
  });

  it('缓存键按请求 URL 归一:同一个上游的多个派生源只拉一次', async () => {
    const calls: string[] = [];
    const spot = binanceVenue('https://data-api.binance.vision');
    // 交易所 Key 派生源:同一个 baseUrl、不同的 venue id(每张 Key 一张卡)。
    const derivedA = { ...spot, id: 'binance_spot_a', provider: spot.provider };
    const derivedB = { ...spot, id: 'binance_spot_b', provider: spot.provider };
    const feed = createHostFeed({
      fetchJson: async (url) => {
        calls.push(url);
        return { status: 200, body: EXCHANGE_INFO };
      },
      venues: [derivedA, derivedB],
      now: () => 1_700_000_000_000,
    });
    await feed.symbols('binance_spot_a');
    await feed.symbols('binance_spot_b');
    expect(calls).toHaveLength(1);
  });

  it('并发查询共享一个 Promise', async () => {
    let release: (value: { status: number; body: unknown }) => void = () => {};
    const pending = new Promise<{ status: number; body: unknown }>((resolve) => { release = resolve; });
    const calls: string[] = [];
    const feed = createHostFeed({
      fetchJson: async (url) => { calls.push(url); return pending; },
    });
    const first = feed.symbols('binance');
    const second = feed.symbols('binance');
    expect(calls).toHaveLength(1);
    release({ status: 200, body: EXCHANGE_INFO });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(calls).toHaveLength(1);
  });

  it('未知 venue / 没有枚举的 venue → not-covered,且不打上游', async () => {
    const calls: string[] = [];
    const feed = createHostFeed({
      fetchJson: async (url) => {
        calls.push(url);
        return { status: 200, body: {} };
      },
      // 没有 symbolsRequest/parseSymbols 的源不能列标的(通用源就是这种)。
      venues: [{
        id: 'binance',
        provider: 'binance',
        timeframes: ['60'],
        maxLimit: 1000,
        notCoveredStatus: [400],
        request: () => ({ url: 'http://x/klines' }),
        parse: () => [],
      }],
    });
    await expect(feed.symbols('kraken')).rejects.toMatchObject({ code: 'not-covered' });
    await expect(feed.symbols('binance')).rejects.toMatchObject({ code: 'not-covered' });
    expect(calls).toHaveLength(0);
  });

  it('429 → rate-limited;失败不缓存(重试会再打上游)', async () => {
    const { feed, calls } = symbolsFeed({ status: 429 });
    await expect(feed.symbols('binance')).rejects.toMatchObject({ code: 'rate-limited' });
    await expect(feed.symbols('binance')).rejects.toMatchObject({ code: 'rate-limited' });
    expect(calls).toHaveLength(2);
  });

  it('非 2xx → upstream-error;解析失败也折成 upstream-error', async () => {
    await expect(symbolsFeed({ status: 500 }).feed.symbols('binance'))
      .rejects.toMatchObject({ code: 'upstream-error' });
    await expect(symbolsFeed({ body: { symbols: [{ status: 'TRADING' }] } }).feed.symbols('binance'))
      .rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('上游请求抛错(网络/超时)→ upstream-error', async () => {
    const feed = createHostFeed({
      fetchJson: async () => { throw new Error('offline'); },
    });
    await expect(feed.symbols('binance'))
      .rejects.toMatchObject({ code: 'upstream-error', message: expect.stringContaining('offline') });
  });

  it('返回副本:调用方改 symbols 不会污染缓存', async () => {
    const { feed } = symbolsFeed();
    const first = await feed.symbols('binance');
    first.symbols[0]!.ticker = 'HACKED';
    const second = await feed.symbols('binance');
    expect(second.symbols[0]?.ticker).toBe('BTCUSDT');
  });

  it('symbolInfo 从同一份目录里查(不额外打上游),大小写不敏感', async () => {
    const { feed, calls } = symbolsFeed();
    await expect(feed.symbolInfo!('binance', 'btcusdt')).resolves.toEqual({
      ticker: 'BTCUSDT',
      description: 'BTC / USDT',
      type: 'crypto',
      mintick: 0.01,
    });
    // 第二次(以及目录命中)都走缓存:一次上游。
    await feed.symbolInfo!('binance', 'BTCUSDT');
    await feed.symbols('binance');
    expect(calls).toHaveLength(1);
  });

  it('symbolInfo:目录里没有 → not-covered;空 ticker → bad-args', async () => {
    const { feed } = symbolsFeed();
    await expect(feed.symbolInfo!('binance', 'NOPE')).rejects.toMatchObject({ code: 'not-covered' });
    await expect(feed.symbolInfo!('binance', '   ')).rejects.toMatchObject({ code: 'bad-args' });
  });
});

describe('createHostFeed:错误映射', () => {
  it('既没有缺省读取面、也没有 per-venue 时,折成 upstream-error 而不是裸异常', async () => {
    const feed = createHostFeed({ now: () => 1_700_000_000_000 });
    await expect(feed.bars(query())).rejects.toMatchObject({
      code: 'upstream-error',
      message: expect.stringContaining('没有配置上游读取面'),
    });
  });

  it('429 → rate-limited,且失败不进缓存(重试会再打上游)', async () => {
    let status = 429;
    const { feed, calls } = makeFeed({
      handler: async () => (status === 429
        ? { status: 429, body: { code: 'rate-limited' } }
        : { status: 200, body: [kline(1_600_000_000_000)] }),
    });
    await expect(feed.bars(query())).rejects.toMatchObject({ code: 'rate-limited' });
    expect(calls).toHaveLength(1);
    status = 200;
    const retried = await feed.bars(query());
    expect(calls).toHaveLength(2);
    expect(retried.bars).toHaveLength(1);
  });

  it('其他非 2xx → upstream-error', async () => {
    const { feed } = makeFeed({ handler: async () => ({ status: 500, body: {} }) });
    await expect(feed.bars(query())).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('venue 判定为「没有这个标的」的 4xx → not-covered', async () => {
    for (const [venue, ticker, status] of [
      ['binance', 'NOPE', 400],
      ['coinbase', 'NOPE', 404],
    ] as const) {
      const { feed } = makeFeed({ handler: async () => ({ status, body: {} }) });
      await expect(feed.bars(query({ venue, ticker })))
        .rejects.toMatchObject({ code: 'not-covered' });
    }
  });

  it('venue 构造请求时抛错(超大日期)也折成 upstream-error', async () => {
    const { feed, calls } = makeFeed();
    await expect(feed.bars(query({
      venue: 'coinbase',
      ticker: 'BTC-USD',
      from: 8_640_000_000_000_001,
      to: 8_640_000_000_000_002,
    }))).rejects.toMatchObject({ code: 'upstream-error' });
    expect(calls).toHaveLength(0);
  });

  it('网络错误 → upstream-error', async () => {
    const { feed } = makeFeed({ handler: async () => { throw new Error('ECONNRESET'); } });
    await expect(feed.bars(query())).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('解析失败 → upstream-error', async () => {
    const { feed } = makeFeed({ handler: async () => ({ status: 200, body: { not: 'an array' } }) });
    await expect(feed.bars(query())).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('未知 venue / 不支持的周期 → not-covered,且不打上游', async () => {
    const { feed, calls } = makeFeed();
    await expect(feed.bars(query({ venue: 'kraken' }))).rejects.toMatchObject({ code: 'not-covered' });
    await expect(feed.bars(query({ timeframe: '2' }))).rejects.toMatchObject({ code: 'not-covered' });
    await expect(feed.bars(query({ venue: 'coinbase', timeframe: '240' })))
      .rejects.toMatchObject({ code: 'not-covered' });
    expect(calls).toHaveLength(0);
  });
});

describe('createHostFeed:参数校验与窗口', () => {
  it('ticker 为空 / from/to/limit 不是有限数 → bad-args', async () => {
    const { feed, calls } = makeFeed();
    await expect(feed.bars(query({ ticker: '   ' }))).rejects.toMatchObject({ code: 'bad-args' });
    await expect(feed.bars(query({ from: Number.POSITIVE_INFINITY })))
      .rejects.toMatchObject({ code: 'bad-args' });
    await expect(feed.bars(query({ to: Number.NaN }))).rejects.toMatchObject({ code: 'bad-args' });
    await expect(feed.bars(query({ limit: Number.NaN }))).rejects.toMatchObject({ code: 'bad-args' });
    expect(calls).toHaveLength(0);
  });

  it('from 晚于 to → bad-args,且不打上游', async () => {
    const { feed, calls } = makeFeed();
    await expect(feed.bars(query({ from: 2_000, to: 1_000 })))
      .rejects.toMatchObject({ code: 'bad-args' });
    expect(calls).toHaveLength(0);
  });

  it('limit 缺省 300,夹在 1..MAX_LIMIT', async () => {
    const { feed, calls } = makeFeed();
    await feed.bars(query({ ticker: 'DEFAULT', limit: undefined }));
    await feed.bars(query({ ticker: 'LOW', limit: 0 }));
    await feed.bars(query({ ticker: 'HIGH', limit: 99_999 }));
    expect(paramsOf(calls[0]?.url ?? '').get('limit')).toBe('300');
    expect(paramsOf(calls[1]?.url ?? '').get('limit')).toBe('1');
    // Binance 自己的上限更小(1000),见下一条用例。
    expect(paramsOf(calls[2]?.url ?? '').get('limit')).toBe('1000');
  });

  it('limit 夹到 venue 自己的上限:Binance 1000 / Coinbase 300 / Hyperliquid 5000', async () => {
    const { feed, calls } = makeFeed();
    await feed.bars(query({ limit: 1001 }));
    expect(paramsOf(calls[0]?.url ?? '').get('limit')).toBe('1000');

    // Coinbase 的端点没有 limit 参数,夹紧体现在默认窗口的起点上。
    const to = 1_700_000_000_000;
    await feed.bars({ venue: 'coinbase', ticker: 'BTC-USD', timeframe: '60', to, limit: 5000 });
    const coinbaseStart = new Date(paramsOf(calls[1]?.url ?? '').get('start') ?? 0).getTime();
    expect(coinbaseStart).toBe(to - 300 * 3_600_000);

    // Hyperliquid 的解析器要对象形状,所以这一条单独造一个 feed。
    const hl = makeFeed({
      handler: async () => ({
        status: 200,
        body: [{ t: 1_600_000_000_000, o: '1', h: '2', l: '0.5', c: '1.5', v: '100' }],
      }),
    });
    await hl.feed.bars({ venue: 'hyperliquid', ticker: 'BTC', timeframe: '60', to, limit: 5000 });
    const body = JSON.parse(hl.calls[0]?.init?.body ?? '{}') as { req: { startTime: number } };
    expect(body.req.startTime).toBe(to - 5000 * 3_600_000);
  });

  it('缺省窗口的 to 是当前 bar 的最后一毫秒(否则形成中的那根不在响应里)', async () => {
    const now = 1_700_000_000_000;
    const { feed, calls } = makeFeed({ now });
    await feed.bars({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' });
    // 60 分钟 × 300 根;`to` 落到当前 bar 的末尾而不是开盘时刻 —— 交易所把 endTime
    // 恰好吃在开盘上时**不含**那根(实测 Binance),于是最新价只能每根跳一次。
    const hour = 3_600_000;
    const bucket = Math.floor(now / hour) * hour;
    const to = bucket + hour - 1;
    expect(paramsOf(calls[0]?.url ?? '').get('startTime')).toBe(String(to - 300 * hour));
    expect(paramsOf(calls[0]?.url ?? '').get('endTime')).toBe(String(to));

    await feed.bars({ venue: 'binance', ticker: 'ETHUSDT', timeframe: 'D' });
    const day = 86_400_000;
    const dayTo = Math.floor(now / day) * day + day - 1;
    expect(paramsOf(calls[1]?.url ?? '').get('startTime')).toBe(String(dayTo - 300 * day));
    expect(paramsOf(calls[1]?.url ?? '').get('endTime')).toBe(String(dayTo));
  });

  it('可注入自定义 venue 集合', async () => {
    const { feed, calls } = makeFeed();
    const custom = {
      id: 'custom',
      provider: 'custom',
      timeframes: ['60'],
      maxLimit: 5000,
      notCoveredStatus: [],
      request: () => ({ url: 'https://example.test/bars' }),
      parse: (payload: unknown) => payload as FeedResult['bars'],
    };
    const withCustom = createHostFeed({
      fetchJson: async (url, init) => {
        calls.push({ url, ...(init === undefined ? {} : { init }) });
        return { status: 200, body: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }] };
      },
      venues: [custom],
    });
    const result = await withCustom.bars(query({ venue: 'custom' }));
    expect(result.bars).toEqual([{ time: 1, open: 1, high: 1, low: 1, close: 1 }]);
    expect(calls[0]?.url).toBe('https://example.test/bars');
    // 旧的 feed 不受影响。
    await expect(feed.bars(query({ venue: 'custom' }))).rejects.toMatchObject({ code: 'not-covered' });
  });
});

describe('createHostFeed:落盘缓存', () => {
  /** 一个只属于这个 describe 的缓存根,结束后删掉。 */
  async function cacheRoot(): Promise<string> {
    return await mkdtemp(join(tmpdir(), 'dsh-invest-feed-cache-'));
  }

  function feedWith(root: string, handler: (url: string) => Promise<{ status: number; body: unknown }>) {
    const fetchJson: FetchJson = (url) => handler(url);
    return createHostFeed({
      fetchJson,
      now: () => 1_700_000_000_000,
      diskCache: createBarsDiskCache({ root }),
    });
  }

  it('成功取数时把 K 线写进 <source>/<SYMBOL>/<SYMBOL>_1h.parquet', async () => {
    const root = await cacheRoot();
    try {
      const feed = feedWith(root, async () => ({ status: 200, body: [kline(1_600_000_000_000, '2.5')] }));
      await feed.bars(query());
      const entry = await createBarsDiskCache({ root }).read({
        source: 'binance',
        symbol: 'BTCUSDT',
        timeframe: '60',
      });
      expect(entry?.bars.map((bar) => bar.close)).toEqual([2.5]);
      expect(await readdir(join(root, 'binance', 'BTCUSDT'))).toContain('BTCUSDT_1h.parquet');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('上游挂了回退到缓存,并带 stale 标记与缓存写入时刻', async () => {
    const root = await cacheRoot();
    try {
      // 第一个实例把数据写进缓存(模拟"上次还能连上")。
      await feedWith(root, async () => ({ status: 200, body: [kline(1_600_000_000_000, '2.5')] })).bars(query());
      // 第二个实例是"进程重启后上游挂了":内存缓存是空的,只剩落盘缓存。
      const offline = feedWith(root, async () => ({ status: 502, body: undefined }));
      const result = await offline.bars(query());
      expect(result.stale).toBe(true);
      expect(result.bars.map((bar) => bar.close)).toEqual([2.5]);
      // asOf 是缓存的写入时刻(第一实例的 now()),不是这次请求的时刻 —— 界面
      // 据此显示"这份有多旧"。
      expect(result.asOf).toBe(1_700_000_000_000);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('缓存里没有这个窗口的数据时报上游错误,而不是拿更早的 K 线填窗', async () => {
    const root = await cacheRoot();
    try {
      // 缓存里只有一根很久以前的 bar(1_600_000_000_000),而请求窗口在它之后。
      await feedWith(root, async () => ({ status: 200, body: [kline(1_600_000_000_000)] })).bars({
        ...query(),
        from: 1_700_000_000_000,
        to: 1_700_100_000_000,
      });
      const offline = feedWith(root, async () => ({ status: 502, body: undefined }));
      await expect(offline.bars({
        ...query(),
        from: 1_700_000_000_000,
        to: 1_700_100_000_000,
      })).rejects.toMatchObject({ code: 'upstream-error' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('not-covered 不回退:参数错误不该被旧数据伪装成成功', async () => {
    const root = await cacheRoot();
    try {
      await feedWith(root, async () => ({ status: 200, body: [kline(1_600_000_000_000)] })).bars(query());
      // Binance 的 notCoveredStatus 是 400(404 在 Coinbase 那边),映射成 not-covered。
      const feed = feedWith(root, async () => ({ status: 400, body: undefined }));
      await expect(feed.bars(query())).rejects.toMatchObject({ code: 'not-covered' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('createFetchJson', () => {
  it('把 fetch 的响应收成 {status, body},并带上超时 signal', async () => {
    const calls: string[] = [];
    let sawSignal = false;
    const fetchJson = createFetchJson(async (url, init) => {
      calls.push(url);
      sawSignal = init?.signal instanceof AbortSignal;
      return { status: 201, json: async () => ({ ok: true }) };
    });
    await expect(fetchJson('https://example.test/bars')).resolves.toEqual({
      status: 201,
      body: { ok: true },
    });
    expect(calls).toEqual(['https://example.test/bars']);
    expect(sawSignal).toBe(true);
  });

  it('普通网络错误原样抛出,不冒充超时', async () => {
    const fetchJson = createFetchJson(async () => { throw new Error('offline'); });
    await expect(fetchJson('https://example.test/bars')).rejects.toThrow('offline');
  });

  it('AbortError 折成可读的超时说明', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    const fetchJson = createFetchJson(async () => { throw abort; });
    await expect(fetchJson('https://example.test/bars')).rejects.toThrow(/超时/);
  });

  it('读 body 时被 abort 也说超时', async () => {
    const abort = new Error('aborted');
    abort.name = 'TimeoutError';
    const fetchJson = createFetchJson(async () => ({
      status: 200,
      json: async () => { throw abort; },
    }));
    await expect(fetchJson('https://example.test/bars')).rejects.toThrow(/超时/);
  });

  it('挂住的 fetch 在超时后 reject,不会永久 pending', async () => {
    const fetchJson = createFetchJson((_url, init) => new Promise<never>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const abort = new Error('aborted');
        abort.name = 'AbortError';
        reject(abort);
      });
    }), 5);
    await expect(fetchJson('https://example.test/bars')).rejects.toThrow(/超时/);
  });

  it('非 JSON 响应体不抛:body 留给 venue 的 parse 报错', async () => {
    const fetchJson = createFetchJson(async () => ({
      status: 502,
      json: async () => { throw new Error('not json'); },
    }));
    const result = await fetchJson('https://example.test/bars');
    expect(result.status).toBe(502);
    expect(result.body).toBeUndefined();
  });

  it('缺省使用全局 fetch', async () => {
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', async () => ({ status: 204, json: async () => ({}) }));
    try {
      await expect(createFetchJson()('https://example.test/bars')).resolves.toEqual({
        status: 204,
        body: {},
      });
    } finally {
      vi.stubGlobal('fetch', original);
    }
  });
});
