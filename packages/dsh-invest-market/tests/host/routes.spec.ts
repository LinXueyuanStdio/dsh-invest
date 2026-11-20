/**
 * `/dsh-invest-market/*` 一次性 HTTP 面的判据。
 *
 * 页面读数据走 WS；这里只有缓存快照的整表读/整批写与一个健康面。用例钉的是
 * 路由层才存在的契约：本机门、失败码、`no-store`、前缀下必须答满。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMarketCacheDb, type MarketCacheDb } from '../../src/host/dataset-cache.ts';
import {
  handleMarketRoute,
  MARKET_CACHE_PATH,
  MARKET_ROUTE_PREFIX,
  type MarketRouteDeps,
  type MarketRouteRequest,
  type MarketRouteResponse,
} from '../../src/host/routes.ts';

let dir = '';
let cache: MarketCacheDb | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-market-routes-'));
});

afterEach(() => {
  cache?.dispose();
  cache = undefined;
  rmSync(dir, { recursive: true, force: true });
});

function depsOf(overrides: Partial<MarketRouteDeps> = {}): MarketRouteDeps {
  cache?.dispose();
  const file = overrides.cacheFile ?? join(dir, 'datasets.sqlite');
  cache = createMarketCacheDb({ file, now: () => 1_000 });
  return { cache, cacheFile: file, ...overrides };
}

interface FakeRequest extends MarketRouteRequest {
  readonly socket: { readonly remoteAddress?: string };
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

function request(options: {
  readonly method?: string;
  readonly url?: string;
  readonly remoteAddress?: string | null;
  readonly body?: string;
} = {}): FakeRequest {
  const method = (options.method ?? 'GET').toUpperCase();
  const base = {
    method,
    ...(options.url === undefined ? {} : { url: options.url }),
    socket: {
      remoteAddress: options.remoteAddress === null ? undefined : options.remoteAddress ?? '127.0.0.1',
    },
  };
  if (options.body === undefined) return base;
  const req: FakeRequest = {
    ...base,
    on(event, listener) {
      if (event === 'data') listener(options.body);
      if (event === 'end') listener();
      return req;
    },
  };
  return req;
}

interface FakeResponse extends MarketRouteResponse {
  readonly headers: Record<string, string>;
  body: string;
  ended: number;
}

function response(): FakeResponse {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    ended: 0,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) {
      this.ended += 1;
      this.body = value ?? '';
    },
  };
}

async function call(
  req: FakeRequest,
  deps: MarketRouteDeps,
): Promise<{ status: number; json: Record<string, unknown>; res: FakeResponse }> {
  const res = response();
  const handled = await handleMarketRoute(req, res, deps);
  expect(handled).toBe(true);
  return {
    status: res.statusCode,
    json: res.body === '' ? {} : JSON.parse(res.body) as Record<string, unknown>,
    res,
  };
}

describe('本机门', () => {
  it('非本机一律 403，连健康面也不例外', async () => {
    for (const path of ['/health', '/cache']) {
      for (const method of ['GET', 'PUT']) {
        const { status, json } = await call(
          request({ method, url: path, remoteAddress: '10.0.0.1' }),
          depsOf(),
        );
        expect(status).toBe(403);
        expect(json).toMatchObject({ ok: false, code: 'forbidden' });
      }
    }
  });

  it('读不到 remoteAddress 时同样拒绝（不降级放行）', async () => {
    const { status } = await call(request({ url: '/health', remoteAddress: null }), depsOf());
    expect(status).toBe(403);
  });
});

describe('前缀与健康面', () => {
  it('缓存路径是前缀 + /cache 的唯一拼法', () => {
    expect(MARKET_CACHE_PATH).toBe(`${MARKET_ROUTE_PREFIX}/cache`);
  });

  it('前缀之外返回 false、不写响应', async () => {
    const res = response();
    const handled = await handleMarketRoute(
      request({ url: '/dsh-invest-other/cache' }),
      res,
      depsOf(),
    );
    expect(handled).toBe(false);
    expect(res.ended).toBe(0);
  });

  it('前缀下未知路径 404，且答满', async () => {
    const { status, json } = await call(request({ url: '/dsh-invest-market/nope' }), depsOf());
    expect(status).toBe(404);
    expect(json).toMatchObject({ ok: false, code: 'not-found' });
  });

  it('健康面报库路径与是否存在', async () => {
    const deps = depsOf();
    const missing = await call(request({ url: `/dsh-invest-market/health?x=1` }), deps);
    expect(missing.status).toBe(200);
    expect(missing.json).toMatchObject({
      ok: true,
      data: { cache: { file: deps.cacheFile, exists: false, path: MARKET_CACHE_PATH } },
    });
    writeFileSync(deps.cacheFile as string, '');
    const present = await call(request({ url: '/health' }), deps);
    expect(present.json).toMatchObject({ ok: true, data: { cache: { exists: true } } });
  });
});

describe('缓存读写', () => {
  it('PUT 写入后 GET 能读回；响应带 no-store', async () => {
    const deps = depsOf();
    const put = await call(
      request({
        method: 'PUT',
        url: '/cache',
        body: JSON.stringify({
          entries: [{ dataset: 'sina:global', data: { quotes: [] }, asOf: 9 }],
        }),
      }),
      deps,
    );
    expect(put.status).toBe(200);
    expect(put.json).toMatchObject({ ok: true, data: { written: 1 } });
    expect(put.res.headers['cache-control']).toBe('no-store');

    const get = await call(request({ url: '/dsh-invest-market/cache?ts=1' }), deps);
    expect(get.status).toBe(200);
    const data = get.json['data'] as { status: string; entries: unknown[] };
    expect(data.status).toBe('ready');
    expect(data.entries).toHaveLength(1);
  });

  it('PUT 空体/坏 JSON 回 400；超限回 413', async () => {
    const deps = depsOf();
    const empty = await call(request({ method: 'PUT', url: '/cache', body: '' }), deps);
    expect(empty.status).toBe(400);
    const broken = await call(request({ method: 'PUT', url: '/cache', body: '{oops' }), deps);
    expect(broken.status).toBe(400);
    const tooLarge = await call(
      request({ method: 'PUT', url: '/cache', body: 'x'.repeat(2 * 1024 * 1024 + 1) }),
      deps,
    );
    expect(tooLarge.status).toBe(413);
  });

  it('不认识的写方法回 405 并带 allow', async () => {
    const { status, res } = await call(request({ method: 'POST', url: '/cache' }), depsOf());
    expect(status).toBe(405);
    expect(res.headers['allow']).toBe('GET, HEAD, PUT');
  });

  it('没有接入缓存时回 503', async () => {
    const { status } = await call(request({ url: '/cache' }), { cacheFile: join(dir, 'x.sqlite') });
    expect(status).toBe(503);
  });
});
