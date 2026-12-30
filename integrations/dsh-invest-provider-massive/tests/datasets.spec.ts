import { describe, expect, it } from 'vitest';
import type { DatasetProvider } from 'dsh-invest';
import { datasetSpecs, massiveDatasets } from '../src/host/datasets/index.ts';
import { DatasetError } from '../src/host/datasets/factory.ts';
import { envAuth, openGate, portOf } from './helpers.ts';

const BASE = 'https://example.test';
const auth = envAuth('test-key');
const providers = massiveDatasets({ auth, gate: openGate(), base: BASE });
const provider = (id: string): DatasetProvider => {
  const found = massiveDatasets({ auth, gate: openGate(), base: BASE }).find((one) => one.id === id);
  if (found === undefined) throw new Error(`missing dataset ${id}`);
  return found;
};

const ctx = (params: Record<string, unknown>, port: ReturnType<typeof portOf>['port']) => ({
  params,
  port,
  signal: new AbortController().signal,
});

describe('dataset 目录', () => {
  it('58 个、id 唯一、格式合法', () => {
    expect(providers).toHaveLength(58);
    const ids = providers.map((one) => one.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^massive:[a-z0-9][a-z0-9._-]*$/);
    expect(datasetSpecs()).toHaveLength(58);
  });
});

describe('macro dataset', () => {
  it('treasury-yields：日期过滤 + sort=date.desc + limit', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    await provider('massive:treasury-yields').read(ctx(
      { limit: 5, from: '2026-01-01', to: '2026-02-01' }, fake.port,
    ));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/fed/v1/treasury-yields?');
    expect(url).toContain('date.gte=2026-01-01');
    expect(url).toContain('date.lte=2026-02-01');
    expect(url).toContain('limit=5');
    expect(url).toContain('sort=date.desc');
    expect(fake.calls[0]!.headers?.Authorization).toBe('Bearer test-key');
  });

  it('limit 越界是 bad-args', async () => {
    const error = await provider('massive:inflation').read(ctx({ limit: 0 }, portOf(() => ({ status: 200, body: {} })).port)).catch((one: unknown) => one);
    expect(error).toBeInstanceOf(DatasetError);
    expect((error as DatasetError).code).toBe('bad-args');
  });
});

describe('其他 dataset 的请求形状', () => {
  it('dividends 用 ex_dividend_date 区间', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    await provider('massive:dividends').read(ctx({ ticker: 'aapl', from: '2026-01-01', to: '2026-06-01' }, fake.port));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/stocks/v1/dividends?');
    expect(url).toContain('ticker=AAPL');
    expect(url).toContain('ex_dividend_date.gte=2026-01-01');
    expect(url).toContain('ex_dividend_date.lte=2026-06-01');
  });

  it('income-statements 用 tickers + timeframe', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    await provider('massive:income-statements').read(ctx({ ticker: 'AAPL', timeframe: 'quarterly', limit: 2 }, fake.port));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/stocks/financials/v1/income-statements?');
    expect(url).toContain('tickers=AAPL');
    expect(url).toContain('timeframe=quarterly');
    expect(url).toContain('limit=2');
  });

  it('indicator：timeframe → timespan，limit/order', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: { values: [] } } }));
    await provider('massive:sma').read(ctx({ ticker: 'aapl', timeframe: '1h', window: 20 }, fake.port));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/v1/indicators/sma/AAPL?');
    expect(url).toContain('timespan=hour');
    expect(url).toContain('window=20');
    expect(url).toContain('order=desc');
  });

  it('option-chain 的 path 带 underlying，limit 上限 250', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    await provider('massive:option-chain').read(ctx({ underlying: 'aapl', limit: 250 }, fake.port));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/v3/snapshot/options/AAPL?');
    expect(url).toContain('limit=250');
    const tooMany = await provider('massive:option-chain')
      .read(ctx({ underlying: 'aapl', limit: 500 }, fake.port))
      .catch((one: unknown) => one);
    expect(tooMany).toBeInstanceOf(DatasetError);
    expect((tooMany as DatasetError).code).toBe('bad-args');
  });

  it('futures-contracts 把 ticker / productCode 传给 product_code', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    await provider('massive:futures-contracts').read(ctx({ productCode: 'gc', active: true }, fake.port));
    const url = fake.calls[0]!.url;
    expect(url).toContain('/futures/v1/contracts?');
    expect(url).toContain('product_code=GC');
    expect(url).toContain('active=true');
  });

  it('fx-conversion 走 from/to 路径', async () => {
    const fake = portOf(() => ({ status: 200, body: { converted: 123 } }));
    await provider('massive:fx-conversion').read(ctx({ from: 'eur', to: 'usd', amount: 100 }, fake.port));
    expect(fake.calls[0]!.url).toContain('/v1/conversion/EUR/USD?');
    expect(fake.calls[0]!.url).toContain('amount=100');
  });
});

describe('dataset 错误分类', () => {
  it('403 → not-covered，429 → rate-limited，缺 Key → unconfigured', async () => {
    const denied = portOf(() => ({ status: 403, body: {} }));
    const forbidden = await provider('massive:ratios').read(ctx({ ticker: 'AAPL' }, denied.port)).catch((one: unknown) => one);
    expect(provider('massive:ratios').classifyError!(forbidden)).toBe('not-covered');

    const limited = portOf(() => ({ status: 429, body: {} }));
    const rate = await provider('massive:ratios').read(ctx({ ticker: 'AAPL' }, limited.port)).catch((one: unknown) => one);
    expect(provider('massive:ratios').classifyError!(rate)).toBe('rate-limited');

    const keyless = massiveDatasets({ auth: envAuth(undefined), gate: openGate(), base: BASE })
      .find((one) => one.id === 'massive:ratios')!;
    const missing = await keyless.read(ctx({ ticker: 'AAPL' }, portOf(() => ({ status: 200, body: {} })).port)).catch((one: unknown) => one);
    expect(keyless.classifyError!(missing)).toBe('unconfigured');
  });
});

describe('逐笔与涨跌榜', () => {
  it.each([
    ['stock-trades', 'AAPL', '/v3/trades/AAPL'],
    ['option-quotes', 'O:SPY280121C00750000', '/v3/quotes/O%3ASPY280121C00750000'],
    ['fx-quotes', 'C:EURUSD', '/v3/quotes/C%3AEURUSD'],
    ['crypto-trades', 'X:BTCUSD', '/v3/trades/X%3ABTCUSD'],
    ['futures-trades', 'GCZ6', '/futures/v1/trades/GCZ6'],
  ])('%s 的时间窗口、纳秒精度与排序', async (id, ticker, path) => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    const to = '1753851600000000001';
    await provider('massive:' + id).read(ctx({ ticker, from: '2025-01-01', to, order: 'asc' }, fake.port));
    const url = new URL(fake.calls[0]!.url);
    expect(url.pathname).toBe(path);
    expect(url.searchParams.get('timestamp.gte')).toBe('2025-01-01');
    expect(url.searchParams.get('timestamp.lte')).toBe(to);
    expect(url.searchParams.get('sort')).toBe(id.startsWith('futures') ? 'timestamp.asc' : 'timestamp');
    expect(url.searchParams.get('order')).toBe(id.startsWith('futures') ? null : 'asc');
  });

  it('最新报价和涨跌榜路径正确，错误市场和参数在出站前拒绝', async () => {
    const fake = portOf(({ url }) => ({ status: 200, body: url.includes('nbbo') ? { results: {} } : { tickers: [] } }));
    const quote = provider('massive:stock-last-quote');
    const movers = provider('massive:crypto-movers');
    await quote.read(ctx({ ticker: 'aapl' }, fake.port));
    await movers.read(ctx({ direction: 'losers' }, fake.port));
    await expect(quote.read(ctx({ ticker: 'I:SPX' }, fake.port))).rejects.toMatchObject({ code: 'bad-args' });
    await expect(movers.read(ctx({ direction: 'other' }, fake.port))).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.calls.map((one) => new URL(one.url).pathname)).toEqual([
      '/v2/last/nbbo/AAPL', '/v2/snapshot/locale/global/markets/crypto/losers',
    ]);
  });
});

describe('原始响应边界', () => {
  it.each([
    ['market-status', {}, { market: 'open', serverTime: '2026-01-02T09:30:00Z' }],
    ['market-holidays', {}, []],
    ['stock-day-bar', { ticker: 'AAPL', date: '2026-01-02' }, { symbol: 'AAPL', close: 25 }],
    ['fx-last-quote', { from: 'EUR', to: 'USD' }, { last: { ask: 1 } }],
    ['dividends', { ticker: 'AAPL' }, { results: [], request_id: 'a' }],
    ['option-chain', { underlying: 'AAPL' }, { status: 'OK', count: 0 }],
  ] as const)('%s 保留成功体与合法空值，拒绝无关对象和错误页', async (id, params, body) => {
    const read = (data: unknown) => provider('massive:' + id).read(ctx(params, portOf(() => ({ status: 200, body: data })).port));
    await expect(read(body)).resolves.toEqual(body);
    await expect(read({ unexpected: true })).rejects.toMatchObject({ code: 'upstream-error' });
    await expect(read({ status: 'ERROR', error: 'denied', results: [] })).rejects.toMatchObject({ code: 'upstream-error' });
  });
});
