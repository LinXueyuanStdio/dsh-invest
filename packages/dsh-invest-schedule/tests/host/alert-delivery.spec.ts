/**
 * 宿主投递：inbox 之外的真实一次性任务。
 */

import { describe, expect, it } from 'vitest';
import { deliverHostAlert, type HostScheduleLike } from '../../src/host/alert-delivery.ts';

function host(): { schedule: HostScheduleLike; calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    schedule: {
      async create(request) {
        calls.push(request);
        return { id: 'host-1' };
      },
    },
  };
}

describe('deliverHostAlert', () => {
  it('建一条 at = max(now, 命中)+5s 的真实任务，并回执 id', async () => {
    const fake = host();
    const result = await deliverHostAlert(
      { title: 'BTC 上破', prompt: 'prompt', sessionId: 'sess-1', at: '2026-12-06T00:00:00.000Z' },
      { hostSchedule: () => fake.schedule, hostPage: () => true, now: () => Date.parse('2026-12-06T00:00:10.000Z') },
    );
    expect(result).toEqual({ delivery: 'host', deliveryRef: 'host-1' });
    expect(fake.calls[0]).toMatchObject({
      title: 'BTC 上破',
      prompt: 'prompt',
      timing: { kind: 'at', at: '2026-12-06T00:00:15.000Z' },
      target: { kind: 'session', sessionId: 'sess-1' },
    });
  });

  it('没有绑定会话时 new_once', async () => {
    const fake = host();
    await deliverHostAlert(
      { title: 'x', prompt: 'p', at: '2026-12-06T00:00:00.000Z' },
      { hostSchedule: () => fake.schedule, hostPage: () => true, now: () => Date.parse('2026-12-06T00:00:00.000Z') },
    );
    expect((fake.calls[0] as { target?: unknown }).target).toEqual({ kind: 'new_once' });
  });

  it('hostPage 关闭 / 没有 ctx.schedule / create 抛错都折成 failed', async () => {
    const fake = host();
    expect(await deliverHostAlert(
      { title: 'x', prompt: 'p', at: '2026-12-06T00:00:00.000Z' },
      { hostSchedule: () => fake.schedule, hostPage: () => false, now: () => 0 },
    )).toMatchObject({ delivery: 'failed' });
    expect(await deliverHostAlert(
      { title: 'x', prompt: 'p', at: '2026-12-06T00:00:00.000Z' },
      { hostSchedule: () => undefined, hostPage: () => true, now: () => 0 },
    )).toMatchObject({ delivery: 'failed' });
    expect(await deliverHostAlert(
      { title: 'x', prompt: 'p', at: '2026-12-06T00:00:00.000Z' },
      {
        hostSchedule: () => ({ async create() { throw new Error('boom'); } }),
        hostPage: () => true,
        now: () => 0,
      },
    )).toMatchObject({ delivery: 'failed', deliveryError: 'boom' });
  });
});
