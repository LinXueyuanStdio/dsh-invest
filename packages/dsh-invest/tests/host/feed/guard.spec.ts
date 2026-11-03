/**
 * 出站守卫:失败负缓存 + 指数退避,以及把并发压到上限的信号量。
 *
 * @module tests/host/feed/guard
 */

import { describe, expect, it } from 'vitest';
import { createOutboundGuard, createSemaphore } from '../../../src/host/feed/guard.ts';
import { createFetchJson } from '../../../src/host/feed/index.ts';

const EXCHANGE_INFO = 'https://fapi.binance.com/fapi/v1/exchangeInfo';

describe('outbound guard', () => {
  it('连续失败后指数退避,成功后从 base 重来', () => {
    let now = 0;
    const guard = createOutboundGuard({ now: () => now, baseTtlMs: 2_000, maxTtlMs: 60_000 });
    expect(guard.admit(EXCHANGE_INFO)).toBeUndefined();
    guard.fail(EXCHANGE_INFO);
    expect(guard.admit(EXCHANGE_INFO)).toBe(2_000);

    now = 2_000;
    expect(guard.admit(EXCHANGE_INFO)).toBeUndefined();
    guard.fail(EXCHANGE_INFO);
    expect(guard.admit(EXCHANGE_INFO)).toBe(4_000);

    now += 4_000;
    guard.succeed(EXCHANGE_INFO);
    guard.fail(EXCHANGE_INFO);
    expect(guard.admit(EXCHANGE_INFO)).toBe(2_000);
  });

  it('退避按 host+pathname 分键,query 与别的端点都不受影响', () => {
    let now = 0;
    const guard = createOutboundGuard({ now: () => now, baseTtlMs: 2_000 });
    guard.fail(`${EXCHANGE_INFO}?symbol=BTCUSDT`);
    expect(guard.admit(`${EXCHANGE_INFO}?symbol=ETHUSDT`)).toBe(2_000);
    expect(guard.admit('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT')).toBeUndefined();
    expect(guard.admit('https://data-api.binance.vision/fapi/v1/exchangeInfo')).toBeUndefined();
  });

  it('退避有上限,不会退到天荒地老', () => {
    let now = 0;
    const guard = createOutboundGuard({ now: () => now, baseTtlMs: 2_000, maxTtlMs: 10_000 });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      guard.fail(EXCHANGE_INFO);
      const left = guard.admit(EXCHANGE_INFO);
      expect(left).toBeLessThanOrEqual(10_000);
      now += left ?? 0;
    }
    expect(guard.admit(EXCHANGE_INFO)).toBeUndefined();
  });
});

describe('semaphore', () => {
  it('把并发压到上限,且全部跑完', async () => {
    const gate = createSemaphore(2);
    let live = 0;
    let peak = 0;
    let done = 0;
    await Promise.all(Array.from({ length: 6 }, () => gate.run(async () => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      live -= 1;
      done += 1;
    })));
    expect(peak).toBe(2);
    expect(done).toBe(6);
  });

  it('一个任务抛错不会把名额占死', async () => {
    const gate = createSemaphore(1);
    await expect(gate.run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(gate.run(async () => 'ok')).resolves.toBe('ok');
  });
});

describe('超时与并发闸', () => {
  it('排队时间不计入超时:慢队列里排到的那一枪仍能成功', async () => {
    // 闸门宽度 1:第一个任务占住 120ms,第二个只能排队。
    const gate = createSemaphore(1);
    const first = gate.run(async () => {
      await new Promise((resolve) => { setTimeout(resolve, 120); });
      return 'first';
    });
    let calls = 0;
    const fetchJson = createFetchJson(
      // 真实 fetch 会因 signal 中断而 reject;替身必须照做,否则测不出「排队超时」。
      async (_url: string, init?: { signal?: AbortSignal }) => {
        calls += 1;
        if (init?.signal?.aborted === true) {
          throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
        }
        return { status: 200, text: async () => '{"ok":true}', json: async () => ({ ok: true }) };
      },
      // 超时 50ms:若计时从排队开始,第二枪必然报超时。
      50,
      { semaphore: gate },
    );
    const second = fetchJson('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT');
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toMatchObject({ status: 200 });
    expect(calls).toBe(1);
  });
});
