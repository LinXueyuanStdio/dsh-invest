/**
 * 出站读取面与按主机闸门的接线:冷却是「不发请求的直接失败」,429/5xx 才记失败,
 * 成功一次把主机从退避里放出来。
 *
 * @module tests/host/feed/host-gate-wiring
 */

import { describe, expect, it, vi } from 'vitest';
import { createFetchJson } from '../../../src/host/feed/index.ts';
import { createHostGate, type HostGateLimits } from '../../../src/host/feed/host-gate.ts';
import { createOutboundGuard, createSemaphore, WORKSPACE_QUEUE_LIMITS } from '../../../src/host/feed/guard.ts';
import { createDatasetReader } from '../../../src/host/invest/datasets/read.ts';
import { createDatasetPort } from '../../../src/host/invest/datasets/port.ts';
import type { DatasetReadContext } from '../../../src/shared/invest/dataset.ts';

const URL_A = 'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=1&fs=m:0+f:4';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function limits(overrides: Partial<HostGateLimits> = {}): Partial<HostGateLimits> {
  return {
    burst: 4,
    perSecond: 1_000,
    baseCooldownMs: 30_000,
    maxCooldownMs: 60_000,
    queueWaitMs: 200,
    queueDepth: 8,
    jitterRatio: 0,
    ...overrides,
  };
}

/** 一句就通的替身上游。 */
function response(status = 200): { status: number; json(): Promise<unknown>; text(): Promise<string> } {
  return {
    status,
    async json() { return { ok: true }; },
    async text() { return '{"ok":true}'; },
  };
}

describe('createFetchJson × host gate', () => {
  it('429 在收到响应头时生效，队列里的请求不能补发，晚到的成功不能解除冷却', async () => {
    let now = 0;
    const hostGate = createHostGate({ limits: limits(), now: () => now });
    const guard = createOutboundGuard({ now: () => now });
    const semaphore = createSemaphore(2);
    const late = deferred<ReturnType<typeof response>>();
    const blocked = deferred<ReturnType<typeof response>>();
    const dial = vi.fn(async () => response()).mockImplementationOnce(() => late.promise)
      .mockImplementationOnce(() => blocked.promise);
    const fetchJson = createFetchJson(dial, 1_000, { hostGate, guard, semaphore });
    const earlier = fetchJson(URL_A);
    const limited = fetchJson(URL_A);
    const queued = expect(fetchJson(URL_A)).rejects.toMatchObject({ code: 'rate-limited' });
    const body = deferred<string>();
    blocked.resolve({ ...response(429), text: () => body.promise });
    await queued;
    late.resolve(response());
    await earlier;
    expect(hostGate.cooling(URL_A)).toBe(30_000);
    expect(guard.admit(URL_A)).toBeGreaterThan(0);
    body.resolve('{}');
    await expect(limited).resolves.toMatchObject({ status: 429 });
    expect(dial).toHaveBeenCalledTimes(2);
    now += 30_000;
    await expect(fetchJson(URL_A)).resolves.toMatchObject({ status: 200 });
  });

  it('重拨也要获得配额，队列拒绝不触发主机退避', async () => {
    const hostGate = createHostGate({ limits: limits({ burst: 1, perSecond: 1 }), now: () => 0 });
    const dial = vi.fn(async () => response()).mockRejectedValueOnce(
      Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }),
    );
    const fetchJson = createFetchJson(dial, 1_000, { hostGate });
    await expect(fetchJson(URL_A)).rejects.toMatchObject({ code: 'rate-limited' });
    expect(dial).toHaveBeenCalledTimes(1);
    expect(hostGate.cooling(URL_A)).toBe(0);
  });

  it.each(['令牌', '并发'])('等待%s时取消立即摘队，取消不触发退避', async (kind) => {
    const hostGate = createHostGate({ limits: limits({ burst: 1, perSecond: 2, queueWaitMs: 1_000 }) });
    const semaphore = createSemaphore(1);
    const held = deferred<void>();
    const first = kind === '令牌' ? hostGate.acquire(URL_A) : semaphore.run(() => held.promise);
    const dial = vi.fn(async () => response());
    const fetchJson = createFetchJson(dial, 1_000, { hostGate, semaphore });
    const controller = new AbortController();
    const queued = fetchJson(URL_A, { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(queued).rejects.toMatchObject({ code: 'cancelled' });
    expect(hostGate.snapshot().hosts[0]?.waiting ?? 0).toBe(0);
    expect(semaphore.stats().waiting).toBe(0);
    held.resolve();
    await first;
    expect(dial).not.toHaveBeenCalled();
    expect(hostGate.cooling(URL_A)).toBe(0);
  });

  it('不同工作区、不同 dataset 共享主机额度，强刷不能绕过 Retry-After', async () => {
    let now = 0;
    const hostGate = createHostGate({ limits: limits(), now: () => now });
    const dial = vi.fn(async () => ({ ...response(429), headers: new Headers({ 'Retry-After': '45' }) }));
    const fetchJson = createFetchJson(dial, 1_000, { hostGate });
    const reader = createDatasetReader({
      port: { fetchJson },
      portFor: (_, signal) => createDatasetPort(async () => fetchJson, signal),
      now: () => now,
    });
    const read = async (ctx: DatasetReadContext) => {
      const result = await ctx.port.fetchJson('https://example.org/' + String(ctx.params.path))
        .catch(() => { throw new Error('wrapped transport failure'); });
      if (result.status === 429) throw Object.assign(new Error('429'), { code: 'rate-limited' });
      return result.body;
    };
    const title = { zh: '测试', en: 'test' };
    try {
      await reader.read({ id: 'demo:a', read, title }, { path: 'a' }, { workspace: 'one' });
      now += 31_000;
      const force = () => reader.read({ id: 'demo:b', read, title }, { path: 'b' }, { workspace: 'two', force: true });
      await expect(force()).resolves.toMatchObject({ ok: false, error: { code: 'rate-limited', retryAfterMs: 14_000 } });
      expect(dial).toHaveBeenCalledTimes(1);
      now += 14_000;
      await force();
      expect(dial).toHaveBeenCalledTimes(2);
    } finally {
      reader.dispose();
    }
  });

  it('混合请求有响应时保留 provider 的分类，取消读取时停止拨号', async () => {
    const hostGate = createHostGate({ limits: limits() });
    hostGate.fail(URL_A, 'HTTP 429');
    const dial = vi.fn(async () => response());
    const fetchJson = createFetchJson(dial, 1_000, { hostGate });
    const controller = new AbortController();
    const port = createDatasetPort(async () => fetchJson, controller.signal);
    await expect(port.fetchJson(URL_A)).rejects.toMatchObject({ code: 'rate-limited' });
    expect(port.throttled?.code).toBe('rate-limited');
    await port.fetchJson('https://other.example.org/');
    expect(port.throttled).toBeUndefined();
    controller.abort();
    await expect(port.fetchJson('https://other.example.org/next')).rejects.toMatchObject({ name: 'AbortError' });
    expect(dial).toHaveBeenCalledTimes(1);
  });

  it('工作区并发队列有上限，超时或满队时不出站且不计入主机故障', async () => {
    vi.useFakeTimers();
    const semaphore = createSemaphore(1);
    const held = deferred<void>();
    const first = semaphore.run(() => held.promise);
    try {
      const dial = vi.fn(async () => response());
      const guard = createOutboundGuard();
      const fetchJson = createFetchJson(dial, 1_000, { semaphore, guard });
      const send = () => fetchJson(URL_A, { signal: new AbortController().signal });
      const waiting = Promise.all(Array.from({ length: WORKSPACE_QUEUE_LIMITS.queueDepth }, () =>
        expect(send()).rejects.toMatchObject({ code: 'rate-limited' })));
      expect(semaphore.stats().waiting).toBe(WORKSPACE_QUEUE_LIMITS.queueDepth);
      await expect(send()).rejects.toMatchObject({ code: 'rate-limited' });
      await vi.advanceTimersByTimeAsync(WORKSPACE_QUEUE_LIMITS.queueWaitMs);
      await waiting;
      expect(semaphore.stats().waiting).toBe(0);
      expect(dial).not.toHaveBeenCalled();
      expect(guard.cooling()).toBe(0);
    } finally {
      held.resolve();
      await first;
      vi.useRealTimers();
    }
  });

  it('冷却期内在拨号之前就失败,并带上 retryAfterMs', async () => {
    const gate = createHostGate({ limits: limits({ baseCooldownMs: 30_000 }), random: () => 0.5 });
    const doFetch = vi.fn(async () => response());
    const fetchJson = createFetchJson(doFetch, 5_000, { hostGate: gate });

    gate.fail(URL_A);
    const error = await fetchJson(URL_A).catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: 'rate-limited' });
    expect((error as { retryAfterMs?: number }).retryAfterMs).toBeGreaterThan(29_000);
    expect(doFetch).not.toHaveBeenCalled();
  });

  it('429 让主机进冷却,下一枪不再拨号;2xx 成功后再放行', async () => {
    const gate = createHostGate({ limits: limits(), now: () => 1_000, random: () => 0.5 });
    let status = 429;
    const doFetch = vi.fn(async () => response(status));
    const fetchJson = createFetchJson(doFetch, 5_000, { hostGate: gate });

    const first = await fetchJson(URL_A);
    expect(first.status).toBe(429);
    expect(gate.cooling(URL_A)).toBe(30_000);
    expect(doFetch).toHaveBeenCalledTimes(1);

    await expect(fetchJson(URL_A)).rejects.toMatchObject({ code: 'rate-limited' });
    expect(doFetch).toHaveBeenCalledTimes(1);

    gate.succeed(URL_A);
    status = 200;
    await expect(fetchJson(URL_A)).resolves.toMatchObject({ status: 200 });
    expect(doFetch).toHaveBeenCalledTimes(2);
  });

  it('连接层失败让主机退避', async () => {
    const gate = createHostGate({ limits: limits({ baseCooldownMs: 5_000 }), now: () => 1_000, random: () => 0.5 });
    const doFetch = vi.fn(async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
    });
    const fetchJson = createFetchJson(doFetch, 5_000, { hostGate: gate });
    await expect(fetchJson(URL_A)).rejects.toMatchObject({ code: 'upstream-error' });
    expect(gate.cooling(URL_A)).toBe(5_000);
  });

  it('突发之外的请求先排队再拨号,两次都算成功', async () => {
    const gate = createHostGate({ limits: limits({ burst: 1, perSecond: 100 }), random: () => 0.5 });
    const doFetch = vi.fn(async () => response());
    const fetchJson = createFetchJson(doFetch, 5_000, { hostGate: gate });
    const started = Date.now();
    await Promise.all([fetchJson(URL_A), fetchJson(URL_A)]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(8);
    expect(doFetch).toHaveBeenCalledTimes(2);
    expect(gate.snapshot().hosts[0]?.delayed).toBeGreaterThan(0);
  });

  it('不给闸门时行为不变(直接调用方与测试替身)', async () => {
    const doFetch = vi.fn(async () => response());
    const fetchJson = createFetchJson(doFetch, 5_000);
    for (let i = 0; i < 20; i += 1) {
      await expect(fetchJson(URL_A)).resolves.toMatchObject({ status: 200 });
    }
    expect(doFetch).toHaveBeenCalledTimes(20);
  });
});
