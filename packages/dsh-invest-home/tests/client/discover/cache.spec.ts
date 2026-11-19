/**
 * 浏览器缓存客户端:整页只读一次、写回合并、失败不升级、有界。
 *
 * 这里不测宿主 SQLite(那是 host 项目的用例);只钉客户端自己的契约:并发 `load`
 * 合并成一次 GET、同一 key 的后写覆盖先写、单条超限跳过、写失败把条目留在队里。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCardCacheClient } from '../../../src/client/discover/cache.ts';
import { cardCacheKeyOf } from '../../../src/shared/card-cache.ts';

interface FakeResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

function response(payload: unknown, status = 200): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; },
  };
}

type FetchCall = { readonly url: string; readonly init?: RequestInit };

/** 记录调用、按序回放的 fetch 替身。 */
function fakeFetch(replies: Array<FakeResponse | Error>): {
  readonly fetch: typeof fetch;
  readonly calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), ...(init === undefined ? {} : { init }) });
    const next = replies.shift();
    if (next === undefined) throw new Error('没有排队的响应');
    if (next instanceof Error) throw next;
    return next as unknown as Response;
  });
  return { fetch: fetchImpl as unknown as typeof fetch, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('load', () => {
  it('并发 load 只发一次 GET,并按规范化键建表', async () => {
    const { fetch, calls } = fakeFetch([response({
      ok: true,
      data: {
        status: 'ready',
        entries: [
          {
            dataset: 'x:y',
            params: { market: 'cn', limit: 20 },
            data: { n: 1 },
            asOf: 100,
            cachedAt: 200,
          },
          {
            dataset: 'x:bad',
            params: {},
            data: null,
            asOf: 1,
            cachedAt: 2,
          },
        ],
      },
    })]);
    const now = 1_000;
    const cache = createCardCacheClient({ fetchImpl: fetch, now: () => now });

    await Promise.all([cache.load(), cache.load(), cache.load()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/dsh-invest-home/cards/cache');

    expect(cache.read('x:y', { limit: 20, market: 'cn' })).toEqual({
      data: { n: 1 },
      asOf: 100,
      cachedAt: 200,
    });
    expect(cache.read('x:bad', {})).toBeUndefined();
  });

  it('读失败只降级,不抛也不留下命中', async () => {
    const { fetch } = fakeFetch([new Error('offline')]);
    const cache = createCardCacheClient({ fetchImpl: fetch, now: () => 1_000 });
    await expect(cache.load()).resolves.toBeUndefined();
    expect(cache.read('x:y', {})).toBeUndefined();
  });

  it('HTTP 503 与形状不对都当没有缓存', async () => {
    const first = fakeFetch([response({ ok: false }, 503)]);
    const cache = createCardCacheClient({ fetchImpl: first.fetch });
    await cache.load();
    expect(cache.read('x:y', {})).toBeUndefined();

    const second = fakeFetch([response({ ok: true, data: { entries: 'nope' } })]);
    const other = createCardCacheClient({ fetchImpl: second.fetch });
    await other.load();
    expect(other.read('x:y', {})).toBeUndefined();
  });

  it('超过年龄的条目在客户端也丢掉', async () => {
    const now = 30 * 24 * 60 * 60 * 1000;
    const { fetch } = fakeFetch([response({
      ok: true,
      data: {
        entries: [{
          dataset: 'x:y',
          params: {},
          data: { n: 1 },
          asOf: 1,
          cachedAt: 1,
        }],
      },
    })]);
    const cache = createCardCacheClient({ fetchImpl: fetch, now: () => now });
    await cache.load();
    expect(cache.read('x:y', {})).toBeUndefined();
  });
});

describe('save / flush', () => {
  it('同一 key 只写最后一帧,窗口结束后整批 PUT', async () => {
    vi.useFakeTimers();
    const { fetch, calls } = fakeFetch([
      response({ ok: true, data: { status: 'ready', entries: [] } }),
      response({ ok: true, data: { written: 2 } }),
    ]);
    const cache = createCardCacheClient({ fetchImpl: fetch, now: () => 1_000, flushMs: 100 });
    await cache.load();

    cache.save({ dataset: 'x:y', params: { limit: 20 }, data: { n: 1 }, asOf: 1 });
    cache.save({ dataset: 'x:y', params: { limit: 20 }, data: { n: 2 }, asOf: 2 });
    cache.save({ dataset: 'a:b', params: {}, data: { n: 3 }, asOf: 3 });
    expect(cache.read('x:y', { limit: 20 })?.data).toEqual({ n: 2 });

    await vi.advanceTimersByTimeAsync(100);
    const put = calls.find((call) => call.init?.method === 'PUT');
    expect(put).toBeDefined();
    const body = JSON.parse(String(put?.init?.body)) as { entries: unknown[] };
    expect(body.entries).toHaveLength(2);
    expect(body.entries).toContainEqual({
      dataset: 'x:y',
      params: { limit: 20 },
      data: { n: 2 },
      asOf: 2,
    });
    cache.dispose();
  });

  it('空载荷与超过单条上限的载荷不写', async () => {
    vi.useFakeTimers();
    const { fetch, calls } = fakeFetch([
      response({ ok: true, data: { status: 'ready', entries: [] } }),
    ]);
    const cache = createCardCacheClient({ fetchImpl: fetch, flushMs: 20 });
    await cache.load();
    cache.save({ dataset: 'x:null', params: {}, data: null, asOf: 1 });
    cache.save({ dataset: 'x:big', params: {}, data: { text: 'x'.repeat(300 * 1024) }, asOf: 1 });
    cache.save({ dataset: 'x:ok', params: {}, data: { n: 1 }, asOf: 1 });
    await vi.advanceTimersByTimeAsync(20);
    expect(calls.filter((call) => call.init?.method === 'PUT')).toHaveLength(1);
    cache.dispose();
  });

  it('写回失败把条目留在队里,下一次 flush 再试', async () => {
    vi.useFakeTimers();
    const { fetch, calls } = fakeFetch([
      response({ ok: true, data: { status: 'ready', entries: [] } }),
      new Error('offline'),
      response({ ok: true, data: { written: 1 } }),
    ]);
    const warn = vi.fn();
    const cache = createCardCacheClient({ fetchImpl: fetch, flushMs: 10, warn });
    await cache.load();
    cache.save({ dataset: 'x:y', params: {}, data: { n: 1 }, asOf: 1 });
    await vi.advanceTimersByTimeAsync(10);
    expect(warn).toHaveBeenCalled();

    await cache.flush();
    const puts = calls.filter((call) => call.init?.method === 'PUT');
    expect(puts).toHaveLength(2);
    expect(JSON.parse(String(puts[1]?.init?.body))).toMatchObject({
      entries: [{ dataset: 'x:y', data: { n: 1 } }],
    });
    cache.dispose();
  });

  it('dispose 幂等,之后 read/save 都不再工作', async () => {
    const { fetch } = fakeFetch([response({ ok: true, data: { status: 'ready', entries: [] } })]);
    const cache = createCardCacheClient({ fetchImpl: fetch, flushMs: 1_000 });
    await cache.load();
    cache.dispose();
    cache.dispose();
    cache.save({ dataset: 'x:y', params: {}, data: { n: 1 }, asOf: 1 });
    expect(cache.read('x:y', {})).toBeUndefined();
  });
});

describe('键', () => {
  it('对象键序不同是同一份缓存', async () => {
    const { fetch } = fakeFetch([response({
      ok: true,
      data: {
        entries: [{
          dataset: 'x:y',
          params: { b: 2, a: 1 },
          data: { n: 1 },
          asOf: 1,
          cachedAt: 2,
        }],
      },
    })]);
    const cache = createCardCacheClient({ fetchImpl: fetch, now: () => 10 });
    await cache.load();
    expect(cache.read('x:y', { a: 1, b: 2 })).toBeDefined();
    expect(cardCacheKeyOf('x:y', { a: 1, b: 2 })).toBe(cardCacheKeyOf('x:y', { b: 2, a: 1 }));
  });
});
