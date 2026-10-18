/**
 * `/data/:venue/bars` 路由的单测。
 *
 * 两层分开测:
 *  1. `handleBarsRoute` 自己 —— 路径选择、参数校验、失败码 → 状态码;
 *  2. 通过 `createInvestHandler` 的接线 —— 本机门在前、无 feed 时降级、方法门。
 *
 * 上游的 `fetchJson` 仍然是注入的,所以这里也不碰网络。
 * @module tests/host/feed/route
 */

import { describe, expect, it } from 'vitest';
import { handleBarsRoute, type BarsRequest } from '../../../src/host/feed/route.ts';
import {
  FeedError,
  createHostFeed,
  type FeedQuery,
  type FeedResult,
  type HostFeed,
} from '../../../src/host/feed/index.ts';
import { createInvestHandler, ROUTE_PREFIX } from '../../../src/index.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';

/** 响应替身。 */
interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 造一个响应替身。 */
function makeResponse(): FakeResponse {
  const res: FakeResponse = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { res.headers[name] = value; },
    end(body) { res.body = body ?? ''; },
  };
  return res;
}

/** 解析响应体。 */
function json(res: FakeResponse): Record<string, unknown> {
  return JSON.parse(res.body) as Record<string, unknown>;
}

/** 一个能解析的 Binance 行。 */
function kline(time: number): unknown[] {
  return [time, '1', '2', '0.5', '1.5', '100'];
}

/** 真实 HostFeed + 一个记录上游调用的替身。 */
function realFeed(options: {
  readonly status?: number;
  readonly body?: unknown;
} = {}): { feed: HostFeed; calls: string[] } {
  const calls: string[] = [];
  const feed = createHostFeed({
    now: () => 1_700_000_000_000,
    fetchJson: async (url) => {
      calls.push(url);
      return { status: options.status ?? 200, body: options.body ?? [kline(1_600_000_000_000)] };
    },
  });
  return { feed, calls };
}

/** 一个只回一句话的假 feed。 */
function fakeFeed(result: FeedResult | Error): { feed: HostFeed; queries: FeedQuery[] } {
  const queries: FeedQuery[] = [];
  return {
    queries,
    feed: {
      async bars(query) {
        queries.push(query);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
}

/** 直接调路由,拿到「是否接管」与响应。 */
async function bars(
  options: { url?: string; method?: string },
  feed: HostFeed,
  onResult?: (query: FeedQuery, result: FeedResult) => void | Promise<void>,
): Promise<{ handled: boolean; res: FakeResponse }> {
  const req: BarsRequest = {
    url: options.url ?? '/',
    method: options.method ?? 'GET',
  };
  const res = makeResponse();
  const handled = await handleBarsRoute(req, res, feed, onResult);
  return { handled, res };
}

/** 通过完整处理器调一次(await 异步分支)。 */
async function throughHandler(
  options: { url: string; method?: string; address?: string; feed?: HostFeed },
): Promise<FakeResponse> {
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    ...(options.feed === undefined ? {} : { feed: options.feed }),
  });
  const res = makeResponse();
  await handler({
    url: options.url,
    method: options.method ?? 'GET',
    socket: { remoteAddress: options.address ?? '127.0.0.1' },
  }, res);
  return res;
}

const BARS_PATH = `${ROUTE_PREFIX}/data/binance/bars?ticker=BTCUSDT&timeframe=60`;

describe('handleBarsRoute:路径选择', () => {
  it('非 data 路径不接管', async () => {
    const { handled, res } = await bars({ url: '/health' }, realFeed().feed);
    expect(handled).toBe(false);
    expect(res.statusCode).toBe(0);
  });

  it('斜杠之后不是 bars 的 data 路径不接管', async () => {
    expect((await bars({ url: '/data/binance/klines?ticker=BTCUSDT&timeframe=60' }, realFeed().feed)).handled)
      .toBe(false);
    expect((await bars({ url: '/data/binance' }, realFeed().feed)).handled).toBe(false);
  });

  it('非 GET/HEAD 不接管,交给方法门回 405', async () => {
    expect((await bars({ url: BARS_PATH, method: 'POST' }, realFeed().feed)).handled).toBe(false);
  });

  it('带前缀与去前缀两种形态都接', async () => {
    const prefixed = await bars({ url: BARS_PATH }, realFeed().feed);
    expect(prefixed.handled).toBe(true);
    expect(prefixed.res.statusCode).toBe(200);
    const stripped = await bars({ url: BARS_PATH.slice(ROUTE_PREFIX.length) }, realFeed().feed);
    expect(stripped.handled).toBe(true);
    expect(stripped.res.statusCode).toBe(200);
  });
});

describe('handleBarsRoute:成功响应', () => {
  it('200 {bars, asOf},并禁缓存', async () => {
    const { handled, res } = await bars({ url: BARS_PATH }, realFeed().feed);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    const body = json(res);
    expect(body.asOf).toBe(1_700_000_000_000);
    expect(body.bars).toEqual([{ time: 1_600_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }]);
  });

  it('查询参数被解析成数字并交给 feed', async () => {
    const { feed, queries } = fakeFeed({ bars: [], asOf: 1 });
    await bars({
      url: '/data/binance/bars?ticker=BTCUSDT&timeframe=60&from=1000&to=2000&limit=50',
    }, feed);
    expect(queries).toEqual([{
      venue: 'binance',
      ticker: 'BTCUSDT',
      timeframe: '60',
      from: 1000,
      to: 2000,
      limit: 50,
    }]);
  });

  it('缺省的 from/to/limit 不写进 query,交给 feed 补默认值', async () => {
    const { feed, queries } = fakeFeed({ bars: [], asOf: 1 });
    await bars({ url: '/data/binance/bars?ticker=BTCUSDT&timeframe=60' }, feed);
    expect(queries).toEqual([{ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }]);
  });

  it('observes the result without changing the response', async () => {
    const seen: Array<{ ticker: string; close: number }> = [];
    const { res } = await bars({ url: BARS_PATH }, realFeed().feed, (query, result) => {
      seen.push({ ticker: query.ticker, close: result.bars[0]?.close ?? 0 });
      throw new Error('observer failed');
    });
    expect(res.statusCode).toBe(200);
    expect(seen).toEqual([{ ticker: 'BTCUSDT', close: 1.5 }]);
  });

  it('ticker 与 venue 都做 URL 解码', async () => {
    const { feed, queries } = fakeFeed({ bars: [], asOf: 1 });
    await bars({ url: '/data/binance/bars?ticker=BTC%2FUSD&timeframe=60' }, feed);
    expect(queries[0]?.ticker).toBe('BTC/USD');
  });
});

describe('handleBarsRoute:失败映射', () => {
  it('未知 venue → 404 not-covered', async () => {
    const { handled, res } = await bars({
      url: '/data/kraken/bars?ticker=BTCUSDT&timeframe=60',
    }, realFeed().feed);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
    expect(json(res).code).toBe('not-covered');
    expect(typeof json(res).message).toBe('string');
  });

  it('venue 的 URL 编码非法 → 400 bad-args', async () => {
    const { handled, res } = await bars({
      url: '/data/%ZZ/bars?ticker=BTCUSDT&timeframe=60',
    }, realFeed().feed);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(400);
    expect(json(res).code).toBe('bad-args');
  });

  it('不支持的周期 → 404 not-covered', async () => {
    const { res } = await bars({ url: '/data/binance/bars?ticker=BTCUSDT&timeframe=2' }, realFeed().feed);
    expect(res.statusCode).toBe(404);
    expect(json(res).code).toBe('not-covered');
  });

  it('Binance 400(未知标的)→ 404 not-covered', async () => {
    const { res } = await bars({ url: BARS_PATH }, realFeed({ status: 400 }).feed);
    expect(res.statusCode).toBe(404);
    expect(json(res).code).toBe('not-covered');
  });

  it('Coinbase 404(未知 product)→ 404 not-covered', async () => {
    const { res } = await bars({
      url: '/data/coinbase/bars?ticker=NOPE-USD&timeframe=60',
    }, realFeed({ status: 404 }).feed);
    expect(res.statusCode).toBe(404);
    expect(json(res).code).toBe('not-covered');
  });

  it('Binance 500 仍是 502 upstream-error', async () => {
    const { res } = await bars({ url: BARS_PATH }, realFeed({ status: 500 }).feed);
    expect(res.statusCode).toBe(502);
    expect(json(res).code).toBe('upstream-error');
  });

  it('缺 ticker / 空 ticker → 400 bad-args', async () => {
    for (const url of [
      '/data/binance/bars?timeframe=60',
      '/data/binance/bars?ticker=%20%20&timeframe=60',
    ]) {
      const { res } = await bars({ url }, realFeed().feed);
      expect(res.statusCode, url).toBe(400);
      expect(json(res).code).toBe('bad-args');
    }
  });

  it('缺 timeframe → 400 bad-args', async () => {
    const { res } = await bars({ url: '/data/binance/bars?ticker=BTCUSDT' }, realFeed().feed);
    expect(res.statusCode).toBe(400);
    expect(json(res).code).toBe('bad-args');
  });

  it('limit 必须是 1..5000 的整数', async () => {
    for (const limit of ['0', '6000', 'abc', '1.5', '']) {
      const { res } = await bars({
        url: `/data/binance/bars?ticker=BTCUSDT&timeframe=60&limit=${limit}`,
      }, realFeed().feed);
      expect(res.statusCode, limit).toBe(400);
      expect(json(res).code).toBe('bad-args');
    }
  });

  it('from 晚于 to → 400 bad-args,且不打上游', async () => {
    const { feed, calls } = realFeed();
    const { res } = await bars({
      url: '/data/binance/bars?ticker=BTCUSDT&timeframe=60&from=2000&to=1000',
    }, feed);
    expect(res.statusCode).toBe(400);
    expect(json(res).code).toBe('bad-args');
    expect(calls).toHaveLength(0);
  });

  it('from/to 不是有限数 → 400 bad-args', async () => {
    for (const suffix of ['from=abc', 'from=', 'to=NaN', 'to=Infinity']) {
      const { res } = await bars({
        url: `/data/binance/bars?ticker=BTCUSDT&timeframe=60&${suffix}`,
      }, realFeed().feed);
      expect(res.statusCode, suffix).toBe(400);
    }
  });

  it('feed 的 rate-limited → 429', async () => {
    const { feed } = fakeFeed(new FeedError('rate-limited', '太快了'));
    const { res } = await bars({ url: BARS_PATH }, feed);
    expect(res.statusCode).toBe(429);
    expect(json(res)).toEqual({ code: 'rate-limited', message: '太快了' });
  });

  it('feed 的 upstream-error → 502', async () => {
    const { feed } = fakeFeed(new FeedError('upstream-error', '上游挂了'));
    const { res } = await bars({ url: BARS_PATH }, feed);
    expect(res.statusCode).toBe(502);
    expect(json(res).code).toBe('upstream-error');
  });

  it('feed 的 bad-args → 400', async () => {
    const { feed } = fakeFeed(new FeedError('bad-args', '参数不对'));
    const { res } = await bars({ url: BARS_PATH }, feed);
    expect(res.statusCode).toBe(400);
    expect(json(res)).toEqual({ code: 'bad-args', message: '参数不对' });
  });

  it('feed 抛出的非 FeedError → 502,不把内部细节吞掉', async () => {
    const { feed } = fakeFeed(new Error('boom'));
    const { res } = await bars({ url: BARS_PATH }, feed);
    expect(res.statusCode).toBe(502);
    expect(json(res).code).toBe('upstream-error');
    expect(String(json(res).message)).toContain('boom');
  });
});

describe('通过 createInvestHandler 的接线', () => {
  it('正常请求 200', async () => {
    const res = await throughHandler({ url: BARS_PATH, feed: realFeed().feed });
    expect(res.statusCode).toBe(200);
    expect(typeof json(res).asOf).toBe('number');
  });

  it('本机门在数据路由之前:非本机 403,且不打 feed', async () => {
    const { feed, queries } = fakeFeed({ bars: [], asOf: 1 });
    const res = await throughHandler({ url: BARS_PATH, address: '10.0.0.5', feed });
    expect(res.statusCode).toBe(403);
    expect(queries).toHaveLength(0);
  });

  it('没有 feed 时 data 路径落到既有的 404,而不是崩', async () => {
    const res = await throughHandler({ url: BARS_PATH });
    expect(res.statusCode).toBe(404);
    expect((json(res).error as unknown as { code: string }).code).toBe('not-found');
  });

  it('POST 到 data 路径走既有的方法门 405', async () => {
    const res = await throughHandler({ url: BARS_PATH, method: 'POST', feed: realFeed().feed });
    expect(res.statusCode).toBe(405);
    expect((json(res).error as unknown as { code: string }).code).toBe('method-not-allowed');
  });

  it('非 data 路径在同一个 tick 内写响应(async 处理器不推迟一个微任务)', () => {
    const handler = createInvestHandler(DEFAULT_PREFS);
    const res = makeResponse();
    // 刻意不 await:只 await 的 `/data/` 分支不该让 `/health` 的响应晚一拍。
    void handler({ url: '/health', socket: { remoteAddress: '127.0.0.1' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toBe('');
  });
});
