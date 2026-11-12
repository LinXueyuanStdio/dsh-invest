import { describe, expect, it, vi } from 'vitest';
import { createInvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { StreamFrame } from '../../../../src/shared/invest/stream.ts';

/** 一个可由测试推帧的异步序列。 */
function frameQueue() {
  const pending: StreamFrame[] = [];
  let wake: (() => void) | undefined;
  let ended = false;
  const frames = (async function* () {
    for (;;) {
      if (pending.length === 0) {
        if (ended) return;
        await new Promise<void>((resolve) => { wake = resolve; });
        continue;
      }
      yield pending.shift()!;
    }
  })();
  return {
    frames,
    push(frame: StreamFrame) { pending.push(frame); wake?.(); wake = undefined; },
    end() { ended = true; wake?.(); wake = undefined; },
  };
}

function fakeFacet() {
  const queue = frameQueue();
  const driver = {
    ready: Promise.resolve(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    frames: queue.frames,
    close: vi.fn(async () => { queue.end(); }),
  };
  return {
    queue,
    driver,
    facet: { caps: { channels: ['bars'] as const, connKey: () => 'x#public' }, connect: vi.fn(async () => driver) },
  };
}

const spec = (key: string) => ({
  key,
  series: { venue: 'x', family: 'spot' as const, symbol: 'BTCUSDT', timeframe: '1m' as const },
  channel: 'bars' as const,
});

describe('InvestHub', () => {
  it('订阅后把 driver 的帧投给 sink；peek 拿到最后一帧', async () => {
    const { facet, queue } = fakeFacet();
    const hub = createInvestHub({ streamOf: (venue) => (venue === 'x' ? facet : undefined), port: {} as never, schedule: () => () => {} });
    const got: unknown[] = [];
    const sub = await hub.subscribe('x', spec('t1'), { push: (frame) => got.push(frame) });

    queue.push({ kind: 'frame', key: 't1', payload: { n: 1 } });
    await vi.waitFor(() => expect(got).toEqual([{ payload: { n: 1 } }]));
    expect(hub.peek(spec('t1'))).toEqual({ payload: { n: 1 } });

    sub.stop();
    await hub.dispose();
  });

  it('同一 connKey 的第二个订阅复用 driver，两个 sink 都收到', async () => {
    const { facet, driver, queue } = fakeFacet();
    const hub = createInvestHub({ streamOf: () => facet, port: {} as never, schedule: () => () => {} });
    const a: unknown[] = [];
    const b: unknown[] = [];
    const sa = await hub.subscribe('x', spec('t1'), { push: (f) => a.push(f) });
    const sb = await hub.subscribe('x', spec('t2'), { push: (f) => b.push(f) });
    expect(facet.connect).toHaveBeenCalledTimes(1);
    expect(driver.subscribe).toHaveBeenCalledTimes(2);

    queue.push({ kind: 'frame', key: 't1', payload: 1 });
    queue.push({ kind: 'frame', key: 't2', payload: 2 });
    await vi.waitFor(() => expect(a).toHaveLength(1));
    await vi.waitFor(() => expect(b).toHaveLength(1));

    sa.stop(); sb.stop();
    await hub.dispose();
  });

  it('没有 stream 切面的 venue → not-covered', async () => {
    const hub = createInvestHub({ streamOf: () => undefined, port: {} as never, schedule: () => () => {} });
    await expect(hub.subscribe('nope', spec('t1'), { push: () => {} }))
      .rejects.toMatchObject({ code: 'not-covered' });
    await hub.dispose();
  });

  it('dispose 关闭 driver', async () => {
    const { facet, driver } = fakeFacet();
    const hub = createInvestHub({ streamOf: () => facet, port: {} as never, schedule: () => () => {} });
    await hub.subscribe('x', { ...spec('t1'), workspace: 'ws' }, { push: () => {} });
    await hub.dispose();
    expect(driver.close).toHaveBeenCalledTimes(1);
  });

  it('帧流结束后按退避重连；同一 connKey 只有一条重连链', async () => {
    const queues: ReturnType<typeof frameQueue>[] = [];
    const drivers: Array<{ subscribe: ReturnType<typeof vi.fn> }> = [];
    const connect = vi.fn(async () => {
      const q = frameQueue();
      queues.push(q);
      const d = {
        ready: Promise.resolve(),
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
        frames: q.frames,
        close: vi.fn(async () => { q.end(); }),
      };
      drivers.push(d);
      return d;
    });
    const facet = { caps: { channels: ['bars'] as const, connKey: () => 'x#public' }, connect };
    const retries: Array<() => void> = [];
    const states: string[] = [];
    const hub = createInvestHub({
      streamOf: () => facet,
      port: {} as never,
      schedule: (fn) => { retries.push(fn); return () => {}; },
    });
    const a: unknown[] = [];
    const b: unknown[] = [];
    const sa = await hub.subscribe('x', spec('t1'), { push: (f) => a.push(f), status: (s) => states.push(s) });
    const sb = await hub.subscribe('x', spec('t2'), { push: (f) => b.push(f) });
    expect(connect).toHaveBeenCalledTimes(1);

    queues[0]!.end();
    await vi.waitFor(() => expect(states).toContain('retrying'));
    // 两个订阅者共用一条 slot：只排一次重连。
    expect(retries).toHaveLength(1);
    retries[0]!();
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(drivers[1]!.subscribe).toHaveBeenCalledTimes(2));

    queues[1]!.push({ kind: 'frame', key: 't1', payload: 1 });
    await vi.waitFor(() => expect(a).toHaveLength(1));

    sa.stop(); sb.stop();
    await hub.dispose();
  });

  it('openSocket 透传给 provider 的 connect(init)', async () => {
    const { facet } = fakeFacet();
    const openSocket = vi.fn();
    let seen: unknown;
    const wrapped = {
      ...facet,
      connect: async (init: unknown) => {
        seen = (init as { openSocket?: unknown }).openSocket;
        return facet.connect();
      },
    };
    const hub = createInvestHub({ streamOf: () => wrapped, port: {} as never, schedule: () => () => {}, openSocket });
    await hub.subscribe('x', { ...spec('t1'), workspace: 'ws' }, { push: () => {} });
    expect(typeof seen).toBe('function');
    await (seen as (url: string, opts?: { workspace?: string }) => Promise<unknown>)('wss://x', { workspace: 'ws' });
    expect(openSocket).toHaveBeenCalledWith('wss://x', { workspace: 'ws' });
    await hub.dispose();
  });

  it('退避按 1s/2s/4s 增长；全部退订后定时器不再重连', async () => {
    const queue = frameQueue();
    const driver = {
      ready: Promise.resolve(),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      frames: queue.frames,
      close: vi.fn(async () => { queue.end(); }),
    };
    let calls = 0;
    const connect = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return driver;
      throw new Error('down');
    });
    const facet = { caps: { channels: ['bars'] as const, connKey: () => 'x#public' }, connect };
    const delays: number[] = [];
    const timers: Array<() => void> = [];
    const hub = createInvestHub({
      streamOf: () => facet,
      port: {} as never,
      schedule: (fn, ms) => { delays.push(ms); timers.push(fn); return () => {}; },
    });
    const sub = await hub.subscribe('x', { ...spec('t1'), workspace: 'ws' }, { push: () => {} });

    queue.end();
    await vi.waitFor(() => expect(delays).toEqual([1000]));
    timers[0]!();
    await vi.waitFor(() => expect(delays).toHaveLength(2));
    expect(delays[1]).toBe(2000);
    timers[1]!();
    await vi.waitFor(() => expect(delays).toHaveLength(3));
    expect(delays[2]).toBe(4000);

    sub.stop();
    const before = connect.mock.calls.length;
    timers[2]!();
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect(connect.mock.calls.length).toBe(before);
    await hub.dispose();
  });
});
