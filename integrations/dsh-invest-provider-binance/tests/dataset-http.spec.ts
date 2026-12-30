import { expect, it, vi } from 'vitest';
import { createDatasetGate } from '../src/host/dataset-http.ts';
import { createPremiumIndexDataset } from '../src/host/premium-index.ts';
import { longShort } from '../src/host/long-short.ts';
import { usdmMarketDataset, usdmSettlements } from '../src/host/usdm-market.ts';

it.each([
  { dataset: createPremiumIndexDataset(), params: { ticker: '  ' } },
  { dataset: longShort, params: { exchange: 'Binance', symbol: 'BTCUSDT', kind: 'global-account', interval: '1d', limit: 31 } },
])('$dataset.id 非法参数不能触发任何报价请求', async ({ dataset, params }) => {
  const fetchJson = vi.fn(async () => ({ status: 200, body: {} }));
  await expect(createDatasetGate()(dataset).read({
    params, port: { fetchJson }, signal: new AbortController().signal,
  })).rejects.toMatchObject({ code: 'bad-args' });
  expect(fetchJson).not.toHaveBeenCalled();
});

it.each([true, false])('公开行情测试网=%s 逐类读取，资金费率非法窗口不出站', async testnet => {
  const dataset = usdmMarketDataset(testnet);
  const signal = new AbortController().signal;
  const fetchJson = vi.fn(async (_url: string) => ({ status: 200, body: [] as unknown }));
  const read = (params: Record<string, unknown>) => dataset.read({ params, port: { fetchJson }, signal });
  const funding = { kind: 'funding', ticker: 'BTC/USDT:USDT', from: 0, to: 100, limit: 1 };
  for (const params of [
    { ...funding, from: 101 }, { ...funding, from: '1' }, { ...funding, to: -1 },
    { ...funding, limit: 1001 }, { ...funding, limit: null }, { kind: 'marks', limit: 1 }, { kind: 'unknown' },
  ]) await expect(read(params)).rejects.toMatchObject({ code: 'bad-args' });
  expect(fetchJson).not.toHaveBeenCalled();
  const symbol = 'BTCUSDT';
  for (const [params, body, expected] of [
    [funding, [{ symbol, fundingTime: 50, fundingRate: '-0.01' }], { items: [{ time: 50, rate: -0.01 }] }],
    [{ kind: 'time' }, { serverTime: 50 }, { time: 50 }],
    [{ kind: 'marks' }, [{ symbol, time: 50, markPrice: '3' }], { items: [{ ticker: symbol, price: 3 }] }],
    [{ kind: 'fundingIntervals' }, [{ symbol, fundingIntervalHours: 8 }], { items: [{ intervalMs: 28_800_000 }] }],
    [{ kind: 'instruments' }, { symbols: [] }, { items: [] }],
  ] as const) {
    fetchJson.mockResolvedValueOnce({ status: 200, body });
    await expect(read(params)).resolves.toMatchObject(expected);
    fetchJson.mockResolvedValueOnce({ status: 200, body: [{}] });
    await expect(read(params)).rejects.toThrow();
  }
  expect(fetchJson.mock.calls[0]![0]).toContain('symbol=BTCUSDT&limit=1&startTime=0&endTime=100');
  await expect(read(funding)).resolves.toMatchObject({ items: [] });
});

it('资金费率结算只留最新值，真实空表可读，全坏行拒绝', async () => {
  const read = (body: unknown) => usdmSettlements.read({
    params: {}, signal: new AbortController().signal, port: { fetchJson: async () => ({ status: 200, body }) },
  });
  const row = { symbol: 'BTCUSDT', fundingTime: 10, fundingRate: '0' };
  await expect(read([row, { ...row, fundingTime: 5 }])).resolves.toMatchObject({ rates: { BTCUSDT: { time: 10, rate: 0 } } });
  await expect(read([])).resolves.toMatchObject({ rates: {} });
  await expect(read([{}])).rejects.toThrow();
});

it.each([
  { status: 429, body: {}, ms: 30_000 },
  { status: 418, body: {}, ms: 120_000 },
  { status: 200, body: { code: -1003 }, ms: 30_000 },
])('限流跨同一主机的 dataset 生效，测试网独立 %#', async ({ status, body, ms }) => {
  let now = 0;
  const gate = createDatasetGate(() => now);
  const fetchJson = vi.fn(async () => ({ status: 200, body: { serverTime: 123 } as unknown }))
    .mockResolvedValueOnce({ status, body });
  const ctx = { port: { fetchJson }, params: { kind: 'time' }, signal: new AbortController().signal };
  await expect(gate(usdmSettlements).read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  now = ms - 1;
  await expect(gate(usdmMarketDataset(false)).read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
  await expect(gate(usdmMarketDataset(true)).read(ctx)).resolves.toMatchObject({ time: 123 });
  now = ms;
  await expect(gate(usdmMarketDataset(false)).read(ctx)).resolves.toMatchObject({ time: 123 });
  expect(fetchJson).toHaveBeenCalledTimes(3);
});

it('结算与资金费率周期共用滑窗，额度在出站前检查，已取消请求不发包', async () => {
  let now = 0;
  const gate = createDatasetGate(() => now);
  const fetchJson = vi.fn(async () => ({ status: 200, body: [] }));
  const ctx = { port: { fetchJson }, params: { kind: 'fundingIntervals' }, signal: new AbortController().signal };
  const history = gate(usdmSettlements);
  const intervals = gate(usdmMarketDataset(false));
  await Promise.all(Array.from({ length: 5 }, () => history.read(ctx)));
  await expect(intervals.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(5);
  now = 5000;
  await expect(intervals.read(ctx)).resolves.toMatchObject({ items: [] });
  await expect(history.read({ ...ctx, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchJson).toHaveBeenCalledTimes(6);
});
