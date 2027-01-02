import { afterEach, expect, it, vi } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { requestJson } from '../src/host/http.ts';
import { createDatasets } from '../src/host/datasets/factory.ts';

afterEach(() => { vi.useRealTimers(); });

const url = 'https://example.test/test';
const ok = { status: 200, body: { data: [] } };

it('同一 Key 的不同工作区和接口共享 429 冷却，更换 Key 不受影响', async () => {
  let now = 0;
  const gate = createTokenGate({ limit: 60, windowMs: 60_000, now: () => now, waitMs: 0 });
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 429, body: {} }).mockResolvedValue(ok);
  const providers = createDatasets(['a', 'b'].map(id => ({
    id: 'finnhub:' + id, title: { zh: id, en: id }, path: '/' + id, accept: (body: unknown) => typeof body === 'object',
  })), {
    auth: { credentials: () => ({ resolve: async (_, ws) => ({ value: ws === 'other' ? 'key2' : 'key1' }) }) },
    gate,
  });
  const read = (i: number, workspace: string) => providers[i]!.read({
    workspace, params: {}, signal: new AbortController().signal, port: { fetchJson },
  });
  await expect(read(0, 'one')).rejects.toMatchObject({ code: 'rate-limited' });
  now = 59_999;
  await expect(read(1, 'two')).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
  await expect(read(1, 'other')).resolves.toEqual(ok.body);
  now++;
  await expect(read(1, 'two')).resolves.toEqual(ok.body);
  expect(fetchJson).toHaveBeenCalledTimes(3);
});

it('静态文件重定向也要消耗同一把 Key 的请求额度', async () => {
  const gate = createTokenGate({ limit: 1, windowMs: 60_000, now: Date.now, waitMs: 0 });
  const fetch = vi.fn(async () => ({ status: 302, body: {}, location: 'https://static2.finnhub.io/file/path' }));
  await expect(requestJson({ fetch, gate, url, key: 'test' })).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('并发有界且候补取消后不再出站，配额到期恢复', async () => {
  vi.useFakeTimers();
  const gate = createTokenGate({ limit: 1, windowMs: 1_000, now: Date.now, waitMs: 1_200, maxPending: 1 });
  const fetch = vi.fn(async () => ok);
  const controller = new AbortController();
  const args = { fetch, url, key: 'test', gate };
  await requestJson(args);
  const waiting = requestJson({ ...args, signal: controller.signal });
  await expect(requestJson(args)).rejects.toMatchObject({ code: 'rate-limited' });
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  const pending = requestJson(args);
  await vi.advanceTimersByTimeAsync(999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('限制实际在途数，收到 429 后队列中的任务不再发包', async () => {
  const gate = createTokenGate({ limit: 60, windowMs: 60_000, now: Date.now, waitMs: 1_000, maxActive: 1 });
  let release!: (response: typeof ok) => void;
  const held = new Promise<typeof ok>(resolve => { release = resolve; });
  const fetch = vi.fn(async () => held);
  const first = requestJson({ fetch, url, key: 'test', gate });
  const second = requestJson({ fetch, url, key: 'test', gate });
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(1);
  release({ ...ok, status: 429 });
  await expect(first).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(second).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('套餐分钟额度充足时仍限制一秒内的出站数', async () => {
  let now = 0;
  const gate = createTokenGate({ limit: 60, windowMs: 60_000, now: () => now, waitMs: 0 });
  const fetch = vi.fn(async () => ok);
  const read = () => requestJson({ fetch, url, key: 'test', gate });
  for (let i = 0; i < 30; i++) await read();
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetch).toHaveBeenCalledTimes(30);
  now += 1_000;
  await read();
  expect(fetch).toHaveBeenCalledTimes(31);
});

it('识别 200 内的明确配额错误并拒绝本次窗口内的新请求', async () => {
  const gate = createTokenGate({ limit: 60, windowMs: 60_000, now: Date.now, waitMs: 0 });
  const fetch = vi.fn(async () => ({ status: 200, body: { error: 'API limit reached.' } }));
  for (let i = 0; i < 2; i++) {
    await expect(requestJson({ fetch, url, key: 'test', gate })).rejects.toMatchObject({ code: 'rate-limited' });
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});
