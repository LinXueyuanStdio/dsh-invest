import { expect, it, vi } from 'vitest';
import { createDatasetGate } from '../src/host/dataset-http.ts';
import { usdmMarketDataset, usdmSettlements } from '../src/host/usdm-market.ts';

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
