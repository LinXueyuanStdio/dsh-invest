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
    await hub.subscribe('x', spec('t1'), { push: () => {} });
    await hub.dispose();
    expect(driver.close).toHaveBeenCalledTimes(1);
  });
});
