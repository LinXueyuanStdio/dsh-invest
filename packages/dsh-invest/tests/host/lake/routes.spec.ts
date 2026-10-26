import { describe, expect, it, vi } from 'vitest';
import { handleLakeRoute, type LakeRouteDeps } from '../../../src/host/lake/routes.ts';
import type { HttpRequestLike as LakeRequestLike, HttpResponseLike as LakeResponseLike } from '../../../src/host/lake/http.ts';
import { DEFAULT_SCOPE, ScopeConflictError } from '../../../src/host/lake/scope.ts';

function fakeRes(): LakeResponseLike & { status: number; body: string } {
  const res = {
    statusCode: 0,
    body: '',
    setHeader() {},
    end(body?: string) { res.body = body ?? ''; },
    get status(): number { return res.statusCode; },
  };
  return res as never;
}

function req(method: string, url: string, body?: string): LakeRequestLike {
  const listeners: Record<string, ((chunk?: unknown) => void)[]> = { data: [], end: [], error: [] };
  const value = {
    method,
    url,
    on(event: 'data' | 'end' | 'error', fn: (chunk?: unknown) => void) { (listeners[event] ??= []).push(fn); },
  };
  if (body !== undefined) {
    queueMicrotask(() => {
      for (const fn of listeners.data ?? []) fn(body);
      for (const fn of listeners.end ?? []) fn();
    });
  } else {
    queueMicrotask(() => { for (const fn of listeners.end ?? []) fn(); });
  }
  return value as never;
}

function deps(): LakeRouteDeps {
  const scope = { ...DEFAULT_SCOPE };
  return {
    root: '/lake',
    cache: { dbBytes: () => 10, seriesCount: () => 1 } as never,
    registry: { list: () => [{ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], limits: { weightPerMinute: 2400, cost: () => 1 } }] } as never,
    syncer: {
      status: () => ({ state: 'idle', readOnly: false, pendingJobs: 0 }),
      pause: vi.fn(), resume: vi.fn(),
      enqueue: () => 7, cancel: (id: number) => id === 7,
    } as never,
    readScope: async () => scope,
    writeScope: async (next, expected) => {
      if (expected !== undefined && expected !== scope.revision) throw new ScopeConflictError(expected, scope.revision);
      return { ...next, revision: scope.revision + 1 };
    },
    rebuildCache: vi.fn(async () => undefined),
    listSeries: async () => [{ seriesId: 'binance:usdm:BTCUSDT:trade:5m', firstTs: 1, lastTs: 2, parts: 1, tailRows: 0, bytes: 10 }],
  };
}

describe('lake routes', () => {
  it('GET /lake/status', async () => {
    const res = fakeRes();
    expect(await handleLakeRoute(req('GET', '/lake/status'), res, '/lake/status', deps())).toBe(true);
    const body = JSON.parse(res.body);
    expect(body.readOnly).toBe(false);
    expect(body.venues[0].venue).toBe('binance');
    expect(body.cache.series).toBe(1);
  });

  it('GET /lake/venues 与 /lake/series', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('GET', '/lake/venues'), res, '/lake/venues', deps());
    expect(JSON.parse(res.body).drivers[0].id).toBe('binance');
    const series = fakeRes();
    await handleLakeRoute(req('GET', '/lake/series?venue=binance'), series, '/lake/series', deps());
    expect(JSON.parse(series.body).series).toHaveLength(1);
  });

  it('PUT 订阅冲突 409，成功后 revision+1', async () => {
    const conflict = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', JSON.stringify({ ...DEFAULT_SCOPE, revision: 99 })), conflict, '/lake/subscriptions', deps());
    expect(conflict.status).toBe(409);

    const ok = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', JSON.stringify(DEFAULT_SCOPE)), ok, '/lake/subscriptions', deps());
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body).revision).toBe(2);
  });

  it('backfill 入队与取消', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('POST', '/lake/backfill', JSON.stringify({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: 1, to: 2 })), res, '/lake/backfill', deps());
    expect(res.status).toBe(202);
    expect(JSON.parse(res.body).id).toBe(7);

    const cancel = fakeRes();
    await handleLakeRoute(req('POST', '/lake/backfill/cancel', JSON.stringify({ id: 7 })), cancel, '/lake/backfill/cancel', deps());
    expect(JSON.parse(cancel.body).cancelled).toBe(true);
  });

  it('pause / rebuild / 未知路径 / 超大请求体', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('POST', '/lake/pause', '{}'), res, '/lake/pause', deps());
    expect(res.status).toBe(200);

    const rebuild = fakeRes();
    await handleLakeRoute(req('POST', '/lake/rebuild-cache'), rebuild, '/lake/rebuild-cache', deps());
    expect(rebuild.status).toBe(202);

    const unknown = fakeRes();
    expect(await handleLakeRoute(req('GET', '/lake/nope'), unknown, '/lake/nope', deps())).toBe(false);

    const big = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', 'x'.repeat(300 * 1024)), big, '/lake/subscriptions', deps());
    expect(big.status).toBe(413);
  });
});
