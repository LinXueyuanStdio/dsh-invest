import { describe, expect, it } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';

describe('createTokenGate', () => {
  it('滑窗内放行 limit 次，超出且等不到就抛 rate-limited', async () => {
    let clock = 0;
    const gate = createTokenGate({ limit: 2, windowMs: 60_000, now: () => clock, waitMs: 0 });
    await gate.take();
    await gate.take();
    await expect(gate.take()).rejects.toThrow(/rate-limited/);
    clock += 60_000;
    await expect(gate.take()).resolves.toBeUndefined();
  });

  it('目录翻页等待下一窗口时行情仍可用，总量不超限', async () => {
    let clock = 0;
    const gate = createTokenGate({
      limit: 2, windowMs: 60_000, now: () => clock, waitMs: 0,
      sleep: async (ms) => {
        await gate.take();
        await expect(gate.take()).rejects.toThrow(/本地配额/);
        clock += ms;
      },
    });
    await gate.take('catalog');
    await gate.take('catalog');
    expect(clock).toBe(60_000);
  });

  it('还有等待预算时等到下一个窗口再放行', async () => {
    let clock = 0;
    const gate = createTokenGate({
      limit: 1, windowMs: 1_000, now: () => clock, waitMs: 5_000,
      sleep: async (ms) => { clock += ms; },
    });
    await gate.take();
    await gate.take();
    expect(clock).toBeGreaterThanOrEqual(1_000);
  });
});
