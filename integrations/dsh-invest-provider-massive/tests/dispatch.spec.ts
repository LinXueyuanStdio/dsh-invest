import { afterEach, expect, it, vi } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { massiveCatalogFacet } from '../src/host/catalog.ts';
import { massiveStockAccepts } from '../src/host/symbols.ts';
import { massiveDatasets } from '../src/host/datasets/index.ts';
import { envAuth, portOf } from './helpers.ts';

afterEach(() => { vi.useRealTimers(); });

it('目录逐页扣同资产额度，给 dataset 预留一次，429 后重试不会再次出站', async () => {
  vi.useFakeTimers();
  const gate = createTokenGate({ limit: 2, windowMs: 60_000, waitMs: 0, catalogWaitMs: 65_000, now: Date.now });
  const options = { gate, auth: envAuth('k'), base: 'https://example.test' };
  const catalog = massiveCatalogFacet({
    ...options, bucket: 'stocks', market: 'stocks', rowType: 'stock', accept: massiveStockAccepts,
  });
  const fake = portOf(({ url }) => {
    if (url.includes('cursor=')) return { status: 200, body: { results: [{ ticker: 'MSFT' }] } };
    return { status: 200, body: {
      results: [{ ticker: 'AAPL' }], next_url: options.base + '/v3/reference/tickers?cursor=next',
    } };
  });
  const listing = catalog.list('stock', fake.port);
  await vi.advanceTimersByTimeAsync(0);
  expect(fake.calls).toHaveLength(1);
  const provider = massiveDatasets(options).find(p => p.id === 'massive:dividends')!;
  const http = portOf(() => ({ status: http.calls.length === 1 ? 200 : 429, body: { results: [] } }));
  const read = () => provider.read({ signal: new AbortController().signal, port: http.port, params: {} });
  await read();
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(http.calls).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(fake.calls).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect((await listing).map(row => row.ticker)).toEqual(['AAPL', 'MSFT']);
  expect(fake.calls).toHaveLength(2);
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(http.calls).toHaveLength(2);
});

function setup() {
  vi.useFakeTimers();
  const gate = createTokenGate({
    limit: Infinity, windowMs: 60_000, waitMs: 100, now: Date.now,
    maxConcurrent: 1, maxQueued: 1,
  });
  type Response = { status: number; body: unknown };
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  const respond = vi.fn(async () => ({ status: 200, body: { results: [] } } as Response));
  const { port, calls } = portOf(respond.mockImplementationOnce(() => pending));
  const all = massiveDatasets({ auth: envAuth('k'), gate });
  const run = (slug: string, signal = new AbortController().signal) => all.find(p => p.id === 'massive:' + slug)!
    .read({ port, params: { ticker: 'AAPL' }, signal });
  return { run, calls, release };
}

it('同资产桶共用并发和队列，取消让位，429 挡住排队请求，其他资产桶可读', async () => {
  const { run, calls, release } = setup();
  const a = run('dividends');
  const cancel = new AbortController();
  const b = run('splits', cancel.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toHaveLength(1);
  await expect(run('dividends')).rejects.toMatchObject({ code: 'rate-limited' });
  cancel.abort();
  await expect(b).rejects.toMatchObject({ name: 'AbortError' });
  const c = run('splits');
  await vi.advanceTimersByTimeAsync(0);
  release({ status: 429, body: {} });
  await expect(a).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(c).rejects.toMatchObject({ code: 'rate-limited' });
  expect(calls).toHaveLength(1);
  await run('exchanges');
  await vi.advanceTimersByTimeAsync(60_000);
  await run('dividends');
  expect(calls).toHaveLength(3);
});

it('达到等待预算即拒绝，释放在途请求不会唤醒已超时的请求', async () => {
  const { run, calls, release } = setup();
  const first = run('dividends');
  const rejected = expect(run('splits')).rejects.toMatchObject({ code: 'rate-limited' });
  await vi.advanceTimersByTimeAsync(100);
  await rejected;
  release({ status: 200, body: { results: [] } });
  await first;
  expect(calls).toHaveLength(1);
});

it('同一免费资产桶额度耗尽后等待窗口可取消，取消不扣下一轮额度', async () => {
  vi.useFakeTimers();
  const gate = createTokenGate({ limit: 1, windowMs: 60_000, waitMs: 5_000, now: Date.now });
  const all = massiveDatasets({ auth: envAuth('k'), gate });
  const { port, calls } = portOf(() => ({ status: 200, body: { results: [] } }));
  const read = (slug: string, ticker: string, signal = new AbortController().signal) =>
    all.find(p => p.id === 'massive:' + slug)!.read({ port, signal, params: { ticker } });
  await read('dividends', 'AAPL');
  await expect(read('splits', 'MSFT')).rejects.toMatchObject({ code: 'rate-limited' });
  await vi.advanceTimersByTimeAsync(58_000);
  const controller = new AbortController();
  const pending = read('splits', 'MSFT', controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(2_000);
  await read('splits', 'MSFT');
  expect(calls).toHaveLength(2);
});
