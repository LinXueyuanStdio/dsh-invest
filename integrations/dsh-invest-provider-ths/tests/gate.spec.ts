import { afterEach, expect, it, vi } from 'vitest';
import { apiDatasets } from '../src/host/api-datasets.ts';
import { ThsClient } from '../src/host/api-client.ts';
import { RequestWindow } from '../src/host/window.ts';
import { thsDatasets } from '../src/host/datasets.ts';

afterEach(() => { vi.useRealTimers(); });
const ok = { status: 200, body: { code: 0, data: { item: [] } } };

it('公开榜单、字节与解禁分页共享冷却，期满再出站', async () => {
  let now = 0;
  const fetchJson = vi.fn(async () => ({ status: 429, body: {} }));
  const providers = thsDatasets({ now: () => now });
  const ctx = { params: {}, signal: new AbortController().signal, port: { fetchJson } };
  for (const provider of providers) {
    await expect(provider.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  }
  expect(fetchJson).toHaveBeenCalledTimes(1);
  now += 60_000;
  await expect(providers[1]!.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('竞价与基金共享并发和冷却，排队请求不补发，晚到成功不解除冷却', async () => {
  let now = 0;
  const client = new ThsClient(() => undefined, () => 'key', () => now, 6);
  const pending: ((value: { status: number; body: unknown }) => void)[] = [];
  const fetchJson = vi.fn(() => new Promise<{ status: number; body: unknown }>(resolve => pending.push(resolve)));
  const read = (path: string) => client.get({ fetchJson }, '/api/' + path, {});
  const requests = Promise.allSettled(['a-share/special-data/auction-opportunity-dates',
    'fund/indicators/line', 'fund/indicators/table', 'fund/diagnostics/detail',
    'a-share/special-data/auction-stock-opportunities'].map(read));
  await vi.waitFor(() => expect(pending).toHaveLength(4));
  pending[0]!({ status: 429, body: { code: 4001 } });
  for (const finish of pending.slice(1)) finish(ok);
  const results = await requests;
  expect(results[4]).toMatchObject({ status: 'rejected', reason: { code: 'rate-limited' } });
  now = 999;
  await expect(read('fund/indicators/table')).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(4);
  now++;
  fetchJson.mockResolvedValueOnce(ok);
  await expect(read('fund/indicators/table')).resolves.toEqual({ item: [] });
});

it('同一 Key 跨路径累计滑窗，等待可取消，换 Key 不被拖慢', async () => {
  vi.useFakeTimers();
  const client = new ThsClient(() => undefined, () => 'key', Date.now, 2);
  const fetchJson = vi.fn(async () => ok);
  const read = (signal?: AbortSignal, key = 'key') => client.get({ fetchJson }, '/api/a', {}, { signal, credentials: { apiKey: key } });
  await client.get({ fetchJson }, '/api/b', {});
  await read();
  const controller = new AbortController();
  const pending = read(controller.signal);
  await read(undefined, 'other');
  expect(fetchJson).toHaveBeenCalledTimes(3);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const again = read();
  await vi.advanceTimersByTimeAsync(999);
  expect(fetchJson).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  await again;
  expect(fetchJson).toHaveBeenCalledTimes(4);
});

it('在途数、队长、等待时长均有上限，超时不补发', async () => {
  vi.useFakeTimers();
  const window = new RequestWindow(Date.now, 6, 2);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const send = vi.fn(() => held);
  const first = [window.run(undefined, send), window.run(undefined, send)];
  const queued = Array.from({ length: 16 }, () => window.run(undefined, send));
  const timeout = Promise.all(queued.map(item => expect(item).rejects.toMatchObject({ code: 'rate-limited' })));
  await expect(window.run(undefined, send)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(send).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2_500);
  await timeout;
  release();
  await Promise.all(first);
  expect(send).toHaveBeenCalledTimes(2);
});

it('首个请求在取消后才收到 429，同一 Key 仍遵守冷却', async () => {
  const client = new ThsClient(() => undefined, () => 'key');
  const controller = new AbortController();
  const fetchJson = vi.fn(async () => {
    controller.abort();
    return { status: 429, body: {} };
  });
  const path = '/api/meta/tickers/search';
  await expect(client.get({ fetchJson }, path, {}, { signal: controller.signal })).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(client.get({ fetchJson }, path, {})).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
});

it.each([
  ['ths:hot-list', { period: 'month' }],
  ['ths:northbound', { unexpected: true }],
  ['ths:limit-up', { date: '2026-02-29' }],
  ['ths:hot-reason', { date: '2026-02-29' }],
  ['ths:lockup', { from: null }],
] as const)('%s 校验参数，HTTP 429 后冷却 60 秒，期满重新发出请求', async (id, badParams) => {
  let now = 0;
  const fetchJson = vi.fn(async () => ({ status: 429, body: {} }));
  const provider = thsDatasets({ now: () => now }).find(item => item.id === id)!;
  const ctx = { params: {}, signal: new AbortController().signal, port: { fetchJson } };
  for (const params of [badParams, { unexpected: 1 }]) {
    await expect(provider.read({ ...ctx, params })).rejects.toMatchObject({ code: 'bad-args' });
  }
  expect(fetchJson).not.toHaveBeenCalled();
  await expect(provider.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  now = 59_999;
  await expect(provider.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
  now++;
  await expect(provider.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('五个公开接口共享每秒四次窗口，失败请求也计入窗口', async () => {
  vi.useFakeTimers();
  const fetchJson = vi.fn(async () => ({ status: 503, body: {} }));
  const ctx = { params: {}, signal: new AbortController().signal, port: { fetchJson } };
  const pending = thsDatasets().map(provider => expect(provider.read(ctx)).rejects.toMatchObject({ code: 'upstream-error' }));
  await vi.advanceTimersByTimeAsync(999);
  expect(fetchJson).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all(pending);
  expect(fetchJson).toHaveBeenCalledTimes(5);
});

it('新股日历的六个子请求和普通查询共享同一密钥的秒窗', async () => {
  vi.useFakeTimers();
  const fetchJson = vi.fn(async () => ok);
  const ctx = { signal: new AbortController().signal, port: { fetchJson } };
  const providers = apiDatasets(new ThsClient(() => undefined, () => 'fake-key', Date.now, 6));
  const calendar = providers.find(item => item.id === 'ths:api-ipo-calendar')!;
  const search = providers.find(item => item.id === 'ths:api-search')!;
  await calendar.read({ ...ctx, params: {} });
  const next = search.read({ ...ctx, params: { q: 'test' } });
  await vi.advanceTimersByTimeAsync(999);
  expect(fetchJson).toHaveBeenCalledTimes(6);
  await vi.advanceTimersByTimeAsync(1);
  await next;
  expect(fetchJson).toHaveBeenCalledTimes(7);
});
