/**
 * HostFeed 与三个 venue 的单测。
 *
 * 上游是**注入的** `fetchJson`,所以这一层不碰网络:缓存/单飞/错误映射的每条
 * 不变量都能逐条钉住。测试同时直接调用 venue 的 `request`/`parse` —— 它们是
 * 纯函数,而 URL 拼错或列序读反都属于「不报错、只是数字属于另一根 K 线」的那类
 * 故障,必须在这里拦下。
 * @module tests/host/feed/feed
 */

import { describe, expect, it, vi } from 'vitest';
import {
  BINANCE,
  COINBASE,
  HYPERLIQUID,
  VENUES,
  createFetchJson,
  createHostFeed,
  type FeedQuery,
  type FeedResult,
  type FetchJson,
} from '../../../src/host/feed/index.ts';

/** 一次上游调用的记录。 */
interface Call {
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
}

/** 一句话把 feed 造出来,并把上游调用收集起来。 */
function makeFeed(options: {
  readonly handler?: (url: string, init?: Call['init']) => Promise<{ status: number; body: unknown }>;
  readonly capacity?: number;
  readonly now?: number;
} = {}): { feed: ReturnType<typeof createHostFeed>; calls: Call[] } {
  const calls: Call[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    if (options.handler === undefined) {
      return { status: 200, body: [[1_600_000_000_000, '1', '2', '0.5', '1.5', '100']] };
    }
    return options.handler(url, init);
  };
  const feed = createHostFeed({
    fetchJson,
    ...(options.capacity === undefined ? {} : { capacity: options.capacity }),
    now: () => options.now ?? 1_700_000_000_000,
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
    expect(url.origin).toBe('https://api.binance.com');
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

describe('createHostFeed:错误映射', () => {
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

  it('limit 缺省 300,夹在 1..5000', async () => {
    const { feed, calls } = makeFeed();
    await feed.bars(query({ ticker: 'DEFAULT', limit: undefined }));
    await feed.bars(query({ ticker: 'LOW', limit: 0 }));
    await feed.bars(query({ ticker: 'HIGH', limit: 99_999 }));
    expect(paramsOf(calls[0]?.url ?? '').get('limit')).toBe('300');
    expect(paramsOf(calls[1]?.url ?? '').get('limit')).toBe('1');
    expect(paramsOf(calls[2]?.url ?? '').get('limit')).toBe('5000');
  });

  it('缺省窗口按周期长度算出,不会从 1970 年开始数', async () => {
    const now = 1_700_000_000_000;
    const { feed, calls } = makeFeed({ now });
    await feed.bars({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' });
    // 60 分钟 × 300 根。
    expect(paramsOf(calls[0]?.url ?? '').get('startTime')).toBe(String(now - 300 * 60 * 60_000));
    expect(paramsOf(calls[0]?.url ?? '').get('endTime')).toBe(String(now));

    await feed.bars({ venue: 'binance', ticker: 'ETHUSDT', timeframe: 'D' });
    expect(paramsOf(calls[1]?.url ?? '').get('startTime')).toBe(String(now - 300 * 86_400_000));
  });

  it('可注入自定义 venue 集合', async () => {
    const { feed, calls } = makeFeed();
    const custom = {
      id: 'custom',
      provider: 'custom',
      timeframes: ['60'],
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

describe('createFetchJson', () => {
  it('把 fetch 的响应收成 {status, body}', async () => {
    const calls: string[] = [];
    const fetchJson = createFetchJson(async (url) => {
      calls.push(url);
      return { status: 201, json: async () => ({ ok: true }) };
    });
    await expect(fetchJson('https://example.test/bars')).resolves.toEqual({
      status: 201,
      body: { ok: true },
    });
    expect(calls).toEqual(['https://example.test/bars']);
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
