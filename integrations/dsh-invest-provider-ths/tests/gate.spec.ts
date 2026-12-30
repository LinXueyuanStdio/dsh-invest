import { afterEach, expect, it, vi } from 'vitest';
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
