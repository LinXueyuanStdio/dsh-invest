import { afterEach, expect, it, vi } from 'vitest';
import { coinglassExtendedDatasets } from '../src/host/extended.ts';
import { coinglassDatasets, readData } from '../src/host/datasets.ts';
import { createRateGate } from '../src/host/gate.ts';

afterEach(() => { vi.useRealTimers(); });

function setup(limit = 30) {
  vi.useFakeTimers();
  const gate = createRateGate({ limit, windowMs: 60_000, maxConcurrent: 1, maxQueued: 1 });
  type Response = { status: number; body: unknown };
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  const fetchJson = vi.fn(async () => ({ status: 200, body: { code: '0', data: [] } } as { status: number; body: unknown }));
  fetchJson.mockImplementationOnce(() => pending);
  const run = (url: string, signal = new AbortController().signal) => readData(
    { port: { fetchJson }, params: {}, signal }, url,
    { auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } }, gate,
  );
  return { run, release, fetchJson };
}

it('跨路径限制并发与队长，排队取消立即让位，业务 429 在放行前进入冷却', async () => {
  const { run, release, fetchJson } = setup();
  const first = run('/history');
  const controller = new AbortController();
  const second = run('/quote', controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchJson).toHaveBeenCalledOnce();
  await expect(run('/other')).rejects.toMatchObject({ code: 'rate-limited' });
  controller.abort();
  await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  const third = run('/other');
  await vi.advanceTimersByTimeAsync(0);
  release({ status: 200, body: { code: '429' } });
  await expect(first).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(third).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60_000);
  await expect(run('/other')).resolves.toEqual([]);
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('等待并发和滑窗共享预算，取消等待窗口的任务不会再发请求', async () => {
  const { run, release, fetchJson } = setup(1);
  const first = run('/history');
  const refused = expect(run('/quote')).rejects.toMatchObject({ code: 'rate-limited' });
  await vi.advanceTimersByTimeAsync(2_000);
  await refused;
  release({ status: 200, body: { code: '0', data: [] } });
  await first;
  await vi.advanceTimersByTimeAsync(57_000);
  const controller = new AbortController();
  const next = run('/other', controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await expect(next).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(fetchJson).toHaveBeenCalledOnce();
  await run('/again');
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('基础和扩展 dataset 共享同一滑窗，切工作区和参数不增加配额', async () => {
  vi.useFakeTimers();
  const options = {
    auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) },
    gate: createRateGate({ limit: 2, windowMs: 60_000 }),
  };
  const [base] = coinglassDatasets(options);
  const rank = coinglassExtendedDatasets(options).find(d => d.id === 'coinglass:exchange-rank')!;
  const fetchJson = vi.fn(async () => ({ status: 200, body: { code: '0', data: [] } }));
  const common = { port: { fetchJson }, signal: new AbortController().signal };
  await Promise.all([
    base!.read({ ...common, params: { coin: 'BTC' }, workspace: 'a' }),
    rank.read({ ...common, params: {}, workspace: 'b' }),
  ]);
  const next = () => base!.read({ ...common, params: { coin: 'ETH' } });
  await expect(next()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(60_000);
  await next();
  expect(fetchJson).toHaveBeenCalledTimes(3);
});
