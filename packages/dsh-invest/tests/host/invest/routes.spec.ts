import { describe, expect, it, vi } from 'vitest';
import { handleRouterRoute } from '../../../src/host/invest/routes.ts';
import type { InvestRouter } from '../../../src/host/invest/router.ts';

function fakeRes() {
  const res = { statusCode: 0, headers: {} as Record<string, string>, body: '' };
  return {
    res: {
      set statusCode(value: number) { res.statusCode = value; },
      get statusCode() { return res.statusCode; },
      setHeader(name: string, value: string) { res.headers[name] = value; },
      end(body?: string) { res.body = body ?? ''; },
    },
    captured: res,
  };
}

const ok = <T>(data: T, asOf = 1) => ({ ok: true as const, data, asOf });

describe('handleRouterRoute', () => {
  it('未匹配的路径返回 false，不写响应', async () => {
    const { res, captured } = fakeRes();
    const handled = await handleRouterRoute({ url: '/data/sse/bars' }, res, {} as InvestRouter);
    expect(handled).toBe(false);
    expect(captured.statusCode).toBe(0);
  });

  it('history: 解析 instrument/timeframe/from/to/limit，200 + JSON', async () => {
    const { res, captured } = fakeRes();
    const router = {
      history: async (q: unknown) => {
        expect(q).toEqual({ instrument: 'sse:510050', timeframe: '1d', from: 1, to: 2, limit: 3 });
        return ok({ venue: 'sse', bars: [] });
      },
    } as unknown as InvestRouter;
    const handled = await handleRouterRoute({ url: '/router/history?instrument=sse%3A510050&timeframe=1d&from=1&to=2&limit=3' }, res, router);
    expect(handled).toBe(true);
    expect(captured.statusCode).toBe(200);
    expect(JSON.parse(captured.body)).toEqual({ ok: true, data: { venue: 'sse', bars: [] }, asOf: 1 });
  });

  it('history: session 透传；非法 session → 400', async () => {
    const { res } = fakeRes();
    const router = {
      history: async (q: unknown) => {
        expect(q).toMatchObject({ instrument: 'fmp:AAPL', timeframe: '1m', session: 'extended' });
        return ok({ venue: 'fmp', bars: [] });
      },
    } as unknown as InvestRouter;
    await handleRouterRoute({ url: '/router/history?instrument=fmp%3AAAPL&timeframe=1m&session=extended' }, res, router);

    const bad = fakeRes();
    const called = vi.fn();
    await handleRouterRoute(
      { url: '/router/history?instrument=fmp%3AAAPL&timeframe=1m&session=overnight' },
      bad.res,
      { history: called } as unknown as InvestRouter,
    );
    expect(bad.captured.statusCode).toBe(400);
    expect(called).not.toHaveBeenCalled();
  });

  it('失败码映射状态：bad-args 400，not-covered 404，rate-limited 429，其余 502', async () => {
    for (const [code, status] of [['bad-args', 400], ['not-covered', 404], ['rate-limited', 429], ['upstream-error', 502], ['cancelled', 499]] as const) {
      const { res, captured } = fakeRes();
      const router = { history: async () => ({ ok: false, code, message: 'x' }) } as unknown as InvestRouter;
      await handleRouterRoute({ url: '/router/history?instrument=a&timeframe=1d' }, res, router);
      expect(captured.statusCode).toBe(status);
      expect(JSON.parse(captured.body)).toEqual({ ok: false, code, message: 'x' });
    }
  });

  it('catalog: 解析 venue/market，200', async () => {
    const { res, captured } = fakeRes();
    const router = { catalog: async (q: unknown) => { expect(q).toEqual({ venue: 'sse', market: 'etf' }); return ok({ venues: ['sse'], rows: [] }); } } as unknown as InvestRouter;
    await handleRouterRoute({ url: '/router/catalog?venue=sse&market=etf' }, res, router);
    expect(captured.statusCode).toBe(200);
  });

  it('quote: instrument 必填，200 + JSON', async () => {
    const { res, captured } = fakeRes();
    const router = {
      quote: async (q: unknown) => {
        expect(q).toEqual({ instrument: 'sse:BTCUSDT' });
        return ok({ venue: 'sse', ticker: { ticker: 'BTCUSDT', price: 1 } });
      },
    } as unknown as InvestRouter;
    await handleRouterRoute({ url: '/router/quote?instrument=sse%3ABTCUSDT' }, res, router);
    expect(captured.statusCode).toBe(200);
    expect(JSON.parse(captured.body)).toMatchObject({ ok: true, data: { venue: 'sse' } });

    const missing = fakeRes();
    await handleRouterRoute({ url: '/router/quote' }, missing.res, router);
    expect(missing.captured.statusCode).toBe(400);
  });
});
