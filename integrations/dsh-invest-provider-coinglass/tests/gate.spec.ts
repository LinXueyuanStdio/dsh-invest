import { describe, expect, it } from 'vitest';
import { createRateGate } from '../src/host/gate.ts';

function clockOf(): { readonly now: () => number; readonly advance: (ms: number) => void } {
  let now = 0;
  return { now: () => now, advance: (ms) => { now += ms; } };
}

async function codeOf(run: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

describe('createRateGate', () => {
  it('窗口内到限额就拒（要等的时间超过 waitMs）', async () => {
    const clock = clockOf();
    const gate = createRateGate({ limit: 2, windowMs: 1000, waitMs: 100, now: clock.now, sleep: async () => {} });
    await gate.take();
    await gate.take();
    expect(await codeOf(() => gate.take())).toBe('rate-limited');
  });

  it('窗口滑过之后恢复', async () => {
    const clock = clockOf();
    const gate = createRateGate({ limit: 1, windowMs: 1000, waitMs: 100, now: clock.now, sleep: async () => {} });
    await gate.take();
    expect(await codeOf(() => gate.take())).toBe('rate-limited');
    clock.advance(1000);
    await gate.take();
  });

  it('还在 waitMs 内就睡到窗口空出，再取配额', async () => {
    const clock = clockOf();
    const sleeps: number[] = [];
    const gate = createRateGate({
      limit: 1,
      windowMs: 1000,
      waitMs: 5000,
      now: clock.now,
      sleep: async (ms) => { sleeps.push(ms); clock.advance(ms); },
    });
    await gate.take();
    await gate.take();
    expect(sleeps).toEqual([1000]);
    expect(clock.now()).toBe(1000);
  });

  it('coolDown 之后 take 报 rate-limited，冷却过后恢复', async () => {
    const clock = clockOf();
    const gate = createRateGate({ limit: 5, windowMs: 60_000, waitMs: 100, now: clock.now, sleep: async () => {} });
    await gate.take();
    gate.coolDown(500);
    expect(await codeOf(() => gate.take())).toBe('rate-limited');
    clock.advance(500);
    await gate.take();
  });

  it('缺省冷却 60 秒', async () => {
    const clock = clockOf();
    const gate = createRateGate({ limit: 5, windowMs: 60_000, waitMs: 100, now: clock.now, sleep: async () => {} });
    gate.coolDown();
    expect(await codeOf(() => gate.take())).toBe('rate-limited');
    clock.advance(59_999);
    expect(await codeOf(() => gate.take())).toBe('rate-limited');
    clock.advance(1);
    await gate.take();
  });
});
