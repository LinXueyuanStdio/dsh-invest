/**
 * `/catalog/*` 路由:一次搜索、状态与按需预热。
 */

import { describe, expect, it, vi } from 'vitest';
import { handleCatalogRoute } from '../../../src/host/catalog/routes.ts';
import type { CatalogIndex } from '../../../src/host/catalog/index.ts';
import type { CatalogWarmer, CatalogWarmStatus } from '../../../src/host/catalog/warm.ts';
import type { HostFeed } from '../../../src/host/feed/index.ts';
import { createInvestHandler, ROUTE_PREFIX } from '../../../src/index.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function response(): FakeResponse {
  const res: FakeResponse = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { res.headers[name] = value; },
    end(body) { res.body = body ?? ''; },
  };
  return res;
}

function json(res: FakeResponse): Record<string, unknown> {
  return JSON.parse(res.body) as Record<string, unknown>;
}

const IDLE: CatalogWarmStatus = {
  running: false, total: 0, done: 0, failed: 0, pending: 0, active: 0,
};

function deps(overrides: {
  available?: boolean;
  rows?: unknown[];
  warm?: CatalogWarmStatus;
  symbolRow?: unknown;
  venues?: unknown[];
} = {}) {
  const search = vi.fn(() => ({
    q: 'BTC', limit: 10, total: 1,
    rows: overrides.rows ?? [{
      venue: 'binance', market: 'spot', ticker: 'BTCUSDT', base: 'BTC', quote: 'USDT', description: 'BTC / USDT',
    }],
  }));
  const status = vi.fn(() => (overrides.available === false
    ? { available: false, rows: 0, venues: [], message: '不可用' }
    : { available: true, rows: 1, venues: [{ venue: 'binance', rows: 1, fetchedAt: 1 }], updatedAt: 1 }));
  const warm = vi.fn(() => overrides.warm ?? IDLE);
  const index = {
    replaceVenue: vi.fn(() => true),
    search,
    symbol: vi.fn(() => overrides.symbolRow),
    status,
    venueFetchedAt: vi.fn(),
    close: vi.fn(),
  } as unknown as CatalogIndex;
  const warmer = {
    warm,
    status: vi.fn(() => overrides.warm ?? IDLE),
    waitForIdle: vi.fn(async () => undefined),
  } as unknown as CatalogWarmer;
  const feed = { symbols: vi.fn(), venues: overrides.venues ?? [] } as unknown as HostFeed;
  return { deps: { index, warmer, feed: async () => feed }, search, status, warm, index, feed, symbol: (index as unknown as { symbol: ReturnType<typeof vi.fn> }).symbol };
}

async function call(route: string, method = 'GET', options: Parameters<typeof deps>[0] = {}) {
  const res = response();
  const handled = await handleCatalogRoute(
    { url: `http://localhost${route}`, method },
    res,
    route.split('?')[0]!,
    deps(options).deps,
  );
  return { handled, res };
}

describe('catalog routes', () => {
  it('GET /catalog/search:一次查询,禁缓存,offset 透传', async () => {
    const context = deps();
    const res = response();
    const handled = await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC&limit=10&offset=20', method: 'GET' },
      res,
      '/catalog/search',
      context.deps,
    );
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(json(res)).toMatchObject({ ok: true, q: 'BTC', limit: 10, total: 1 });
    expect((json(res)['rows'] as unknown[])[0]).toMatchObject({ venue: 'binance', ticker: 'BTCUSDT' });
    expect(context.search).toHaveBeenCalledWith({ q: 'BTC', limit: 10, offset: 20 });
    // 坏 offset(负数/非数字)夹成 0,不把请求打成 400。
    const clamped = deps();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC&offset=-5', method: 'GET' },
      response(),
      '/catalog/search',
      clamped.deps,
    );
    expect(clamped.search).toHaveBeenCalledWith(expect.objectContaining({ offset: 0 }));
  });

  it('GET /catalog/search:venues 透传;缺席是全部,空串是空集,坏 id 被拒', async () => {
    const scoped = deps();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC&venues=binance,coinbase', method: 'GET' },
      response(),
      '/catalog/search',
      scoped.deps,
    );
    expect(scoped.search).toHaveBeenCalledWith(expect.objectContaining({ venues: ['binance', 'coinbase'] }));

    const all = deps();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC', method: 'GET' },
      response(),
      '/catalog/search',
      all.deps,
    );
    expect(all.search).toHaveBeenCalledWith(expect.not.objectContaining({ venues: expect.anything() }));

    const none = deps();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC&venues=', method: 'GET' },
      response(),
      '/catalog/search',
      none.deps,
    );
    expect(none.search).toHaveBeenCalledWith(expect.objectContaining({ venues: [] }));

    const bad = deps();
    const res = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/search?q=BTC&venues=binance,../etc', method: 'GET' },
      res,
      '/catalog/search',
      bad.deps,
    );
    expect(res.statusCode).toBe(400);
    expect(bad.search).not.toHaveBeenCalled();
  });

  it('GET /catalog/symbol:按 venue/ticker 取 type 与 market；不存在 404', async () => {
    const context = deps({ symbolRow: { venue: 'tencent', market: 'spot', ticker: '000001', base: '000001', quote: '', type: 'equity' } });
    const res = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/symbol?venue=tencent&ticker=000001&market=spot', method: 'GET' },
      res,
      '/catalog/symbol',
      context.deps,
    );
    expect(res.statusCode).toBe(200);
    expect(json(res)).toMatchObject({ ok: true, assetClass: 'equity', type: 'equity', market: 'spot' });
    expect(context.symbol).toHaveBeenCalledWith('tencent', '000001', 'spot');

    const missing = response();
    const empty = deps({ symbolRow: undefined });
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/symbol?venue=tencent&ticker=NOPE', method: 'GET' },
      missing,
      '/catalog/symbol',
      empty.deps,
    );
    expect(missing.statusCode).toBe(404);

    const bad = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/symbol?venue=BAD!&ticker=', method: 'GET' },
      bad,
      '/catalog/symbol',
      empty.deps,
    );
    expect(bad.statusCode).toBe(400);
  });

  it('GET /catalog/status:返回索引与预热状态', async () => {
    const { res } = await call('/catalog/status');
    expect(res.statusCode).toBe(200);
    expect(json(res)).toMatchObject({
      ok: true,
      index: { available: true, rows: 1 },
      warming: { running: false },
    });
  });

  it('POST /catalog/warm:校验 venue,启动预热并返回状态', async () => {
    const warmStatus = { ...IDLE, running: true, total: 2 } as CatalogWarmStatus;
    const context = deps({ warm: warmStatus });
    const res = response();
    const handled = await handleCatalogRoute(
      { url: 'http://localhost/catalog/warm?venues=binance,coinbase&force=1', method: 'POST' },
      res,
      '/catalog/warm',
      context.deps,
    );
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(202);
    expect(json(res)).toMatchObject({ ok: true, warming: { running: true, total: 2 } });
    expect(context.warm).toHaveBeenCalledWith(['binance', 'coinbase'], context.feed, { force: true });
  });

  it('坏 venue / 空 venues / 其它方法被拒', async () => {
    const bad = await call('/catalog/warm?venues=binance,../etc', 'POST');
    expect(bad.res.statusCode).toBe(400);
    const empty = await call('/catalog/warm', 'POST');
    expect(empty.res.statusCode).toBe(400);
    const method = await call('/catalog/search?q=BTC', 'POST');
    expect(method.res.statusCode).toBe(405);
    const unknown = await call('/catalog/nope');
    expect(unknown.handled).toBe(true);
    expect(unknown.res.statusCode).toBe(404);
  });

  it('通过 createInvestHandler 接线:本机请求能打到 /catalog/status', async () => {
    const context = deps();
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      catalog: async () => context.deps,
    });
    const res = response();
    await handler({
      url: `${ROUTE_PREFIX}/catalog/status`,
      method: 'GET',
      socket: { remoteAddress: '127.0.0.1' },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(json(res)).toMatchObject({ ok: true, index: { available: true } });
  });

  it('索引不可用时 search 回 503,status 仍可回答 available:false', async () => {
    const search = await call('/catalog/search?q=BTC', 'GET', { available: false });
    expect(search.res.statusCode).toBe(503);
    expect(json(search.res)).toMatchObject({ code: 'unavailable' });
    const status = await call('/catalog/status', 'GET', { available: false });
    expect(status.res.statusCode).toBe(200);
    expect(json(status.res)).toMatchObject({ ok: true, index: { available: false } });
  });
});

describe('catalog alternatives（换源建议）', () => {
  /** 一个只够本用例用的 venue 投影。 */
  function venue(
    id: string,
    timeframes: string[] = ['D', '60'],
    markets: string[] = ['stock'],
    requiresApiKey = false,
  ) {
    return { id, timeframes, markets, requiresApiKey, accepts: () => true };
  }

  const ROWS = [
    { venue: 'tencent', market: '', ticker: '600519', base: '600519', quote: '', name: '贵州茅台', type: 'stock' },
    // 同一上游的衍生身份，不该被当成「另一个源」。
    { venue: 'tencent.sh', market: 'stock', ticker: '600519', base: '600519', quote: '', name: '贵州茅台', type: 'stock' },
    { venue: 'tencent-1d', market: 'stock', ticker: '600519', base: '600519', quote: '', name: '贵州茅台', type: 'equity' },
    { venue: 'eastmoney.sh.stock', market: '', ticker: '600519', base: '600519', quote: '', name: '贵州茅台', type: 'stock' },
    // 同名之外的票不参与（即便 ticker 相同也不该被建议）。
    { venue: 'eastmoney.sz.stock', market: '', ticker: '000001', base: '000001', quote: '', name: '平安银行', type: 'stock' },
  ];

  const ROW = { venue: 'tencent', market: '', ticker: '600519', base: '600519', quote: '', name: '贵州茅台', type: 'stock' };

  it('只建议同名的其它源，并排除同一上游家族', async () => {
    const context = deps({
      symbolRow: ROW,
      rows: ROWS,
      venues: [venue('tencent'), venue('tencent.sh'), venue('tencent-1d'), venue('eastmoney.sh.stock')],
    });
    const res = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/alternatives?instrument=tencent:600519&timeframe=D', method: 'GET' },
      res,
      '/catalog/alternatives',
      context.deps,
    );
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body['name']).toBe('贵州茅台');
    expect((body['candidates'] as Array<Record<string, unknown>>).map((one) => one['instrument']))
      .toEqual(['eastmoney.sh.stock:600519']);
  });

  it('需要 Key 的源排在最后（没配 Key 时点了也是空白）', async () => {
    const context = deps({
      symbolRow: ROW,
      rows: [...ROWS, {
        venue: 'infoway.cn', market: 'stock', ticker: '600519.SH', base: '600519', quote: '', name: '贵州茅台', type: 'stock',
      }],
      venues: [venue('tencent'), venue('eastmoney.sh.stock'), venue('infoway.cn', ['D', '60'], ['stock'], true)],
    });
    const res = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/alternatives?instrument=tencent:600519&timeframe=D', method: 'GET' },
      res,
      '/catalog/alternatives',
      context.deps,
    );
    expect((json(res)['candidates'] as Array<Record<string, unknown>>).map((one) => one['instrument']))
      .toEqual(['eastmoney.sh.stock:600519', 'infoway.cn:600519.SH']);
  });

  it('源不支持这个周期时不建议', async () => {
    const context = deps({
      symbolRow: ROW,
      rows: ROWS,
      venues: [venue('tencent'), venue('eastmoney.sh.stock', ['D'])],
    });
    const res = response();
    await handleCatalogRoute(
      { url: 'http://localhost/catalog/alternatives?instrument=tencent:600519&timeframe=60', method: 'GET' },
      res,
      '/catalog/alternatives',
      context.deps,
    );
    expect(json(res)['candidates']).toEqual([]);
  });

  it('instrument 不合法 → 400；索引不可用 → 503', async () => {
    const bad = await call('/catalog/alternatives?instrument=600519');
    expect(bad.res.statusCode).toBe(400);

    const down = await call('/catalog/alternatives?instrument=tencent:600519', 'GET', { available: false });
    expect(down.res.statusCode).toBe(503);
  });
});
