import { expect, it, vi } from 'vitest';
import { financials, trending } from '../src/host/research.ts';

function context(params: Record<string, unknown>, body: unknown, status = 200) {
  const fetchJson = vi.fn(async (_url: string) => ({ status, body }));
  return { params, port: { fetchJson }, signal: new AbortController().signal };
}

function series(key: string, points: unknown[], symbol = 'AAPL') {
  return { meta: { symbol: [symbol], type: [key] }, [key]: points };
}

function point(raw: unknown, asOfDate = '2025-09-30', currencyCode = 'USD', periodType = '12M') {
  return { asOfDate, currencyCode, periodType, reportedValue: { raw, fmt: '1B' } };
}

it('三表合并只取匹配标的、口径和日期的原值，币种分离，保留亏损与零值', async () => {
  const result = [
    series('annualNetIncome', [point(0, '2024-09-30'), point(-100), null, point(1, '2024-02-30')]),
    series('annualOperatingRevenue', [point(200), point(300, '2025-09-30', 'EUR')]),
    series('annualTotalAssets', [point(900)]),
    series('annualOperatingCashFlow', [point(-50)]),
    series('annualTotalRevenue', [point(null), point(5, '2025-09-30', 'USD', '3M')]),
    series('annualNetIncome', [point(1000)], 'MSFT'),
    series('quarterlyNetIncome', [point(500)]),
  ];
  const ctx = context({ symbol: 'aapl' }, { timeseries: { result } });
  const data = await financials.read(ctx);
  expect(data).toMatchObject({
    symbol: 'AAPL', period: 'annual', statement: 'all', unavailable: expect.arrayContaining(['TotalRevenue']),
    reports: [
      { asOfDate: '2025-09-30', currency: 'EUR', values: { OperatingRevenue: 300 } },
      { asOfDate: '2025-09-30', currency: 'USD', values: { NetIncome: -100, OperatingRevenue: 200, TotalAssets: 900, OperatingCashFlow: -50 } },
      { asOfDate: '2024-09-30', currency: 'USD', values: { NetIncome: 0 } },
    ],
  });
  expect(ctx.port.fetchJson).toHaveBeenCalledOnce();
  const url = new URL(ctx.port.fetchJson.mock.calls[0]![0]);
  expect(url.pathname).toBe('/ws/fundamentals-timeseries/v1/finance/timeseries/AAPL');
  expect(url.searchParams.get('type')?.split(',')).toContain('annualOperatingCashFlow');
});

it.each([['quarterly', '3M'], ['trailing', 'TTM']])('按 %s 请求现金流，不混入资产负债表', async (period, type) => {
  const key = period + 'FreeCashFlow';
  const result = [series(key, [point(123, '2025-03-31', 'CNY', type)], '0700.HK')];
  const ctx = context({ period, statement: 'cashflow', symbol: '0700.HK' }, { timeseries: { result } });
  expect(await financials.read(ctx)).toMatchObject({ reports: [{ currency: 'CNY', periodType: type, values: { FreeCashFlow: 123 } }] });
  const fields = new URL(ctx.port.fetchJson.mock.calls[0]![0]).searchParams.get('type');
  expect(fields).toContain(key);
  expect(fields).not.toMatch(/TotalAssets|NetIncome/);
});

it('热搜按源站名次排列，异常或重复行不导致余下标的排名提前', async () => {
  const quotes = ['AAPL', 'AAPL', 'bad?param', '^HSI', 'BTC-USD'].map((symbol) => ({ symbol }));
  const ctx = context({ region: 'tw', count: 4 }, { finance: { result: [{ quotes, jobTimestamp: 0 }] } });
  expect(await trending.read(ctx)).toEqual({
    region: 'TW', generatedAt: null, items: [{ symbol: 'AAPL', rank: 1 }, { symbol: '^HSI', rank: 4 }],
  });
  expect(ctx.port.fetchJson.mock.calls[0]![0]).toBe('https://query1.finance.yahoo.com/v1/finance/trending/TW?count=4');
  const live = context({}, { finance: { result: [{ quotes, jobTimestamp: 1798308425109 }] } });
  expect(await trending.read(live)).toMatchObject({ generatedAt: 1798308425109, region: 'US' });
});

it('不发非法、已取消或滚动资产负债表查询，区分无覆盖、限流和错误信封', async () => {
  for (const params of [{ symbol: 'AAPL', statement: 'balance', period: 'trailing' }, { symbol: 'AAPL&x=bad' }, { symbol: 'AAPL', period: 'month' }]) {
    const ctx = context(params, {});
    await expect(financials.read(ctx)).rejects.toMatchObject({ code: 'bad-args' });
    expect(ctx.port.fetchJson).not.toHaveBeenCalled();
  }
  for (const params of [{ region: 'US?' }, { count: 51 }, { count: 1.5 }]) {
    const invalid = context(params, {});
    await expect(trending.read(invalid)).rejects.toMatchObject({ code: 'bad-args' });
    expect(invalid.port.fetchJson).not.toHaveBeenCalled();
  }
  const ctx = context({}, {}, 429);
  await expect(trending.read({ ...ctx, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
  expect(ctx.port.fetchJson).not.toHaveBeenCalled();
  expect(trending.classifyError!(await trending.read(ctx).catch((error: unknown) => error))).toBe('rate-limited');
  await expect(financials.read(context({ symbol: 'AAPL' }, { timeseries: { result: [] } }))).rejects.toMatchObject({ kind: 'not-covered' });
  await expect(trending.read(context({}, { finance: { error: { code: 'Forbidden' }, result: [] } }))).rejects.toThrow();
});

it('空热搜属于无覆盖，非空但缺少标的、财报行不是对象属于上游错误', async () => {
  const list = (quotes: unknown[]) => context({}, { finance: { result: [{ quotes }] } });
  await expect(trending.read(list([]))).rejects.toMatchObject({ kind: 'not-covered' });
  await expect(trending.read(list([{}]))).rejects.toMatchObject({ kind: 'upstream-error' });
  const invalid = context({ symbol: 'AAPL' }, { timeseries: { result: [null, 42] } });
  await expect(financials.read(invalid)).rejects.toMatchObject({ kind: 'upstream-error' });
});

it('印度股票代码内的 & 保留在代码内，不能成为第二个参数', async () => {
  const symbol = 'M&M.NS';
  const ctx = context({ symbol }, { timeseries: { result: [series('annualNetIncome', [point(1)], symbol)] } });
  await financials.read(ctx);
  const url = new URL(ctx.port.fetchJson.mock.calls[0]![0]);
  expect(url.pathname).toMatch(/M%26M.NS$/);
  expect(url.searchParams.get('symbol')).toBe(symbol);
  expect(url.searchParams.size).toBe(4);
});
