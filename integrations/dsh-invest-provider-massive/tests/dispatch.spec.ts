import { afterEach, expect, it, vi } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { massiveDatasets } from '../src/host/datasets/index.ts';
import { envAuth, portOf } from './helpers.ts';

afterEach(() => { vi.useRealTimers(); });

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
