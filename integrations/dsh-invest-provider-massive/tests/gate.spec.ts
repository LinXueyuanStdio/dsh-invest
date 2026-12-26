import { describe, expect, it } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';

function clockGate(limit: number, waitMs = 5_000, catalogWaitMs = 65_000) {
  let now = 0;
  const sleeps: number[] = [];
  const gate = createTokenGate({
    limit,
    windowMs: 60_000,
    waitMs,
    catalogWaitMs,
    now: () => now,
    sleep: async (ms) => { sleeps.push(ms); now += ms; },
  });
  return {
    gate,
    sleeps,
    advance: (ms: number) => { now += ms; },
    now: () => now,
  };
}

describe('createTokenGate', () => {
  it('每个资产类别一份滑窗，互不挤占', async () => {
    const { gate } = clockGate(5);
    for (let i = 0; i < 5; i += 1) await gate.take('stocks');
    await expect(gate.take('stocks')).rejects.toMatchObject({ code: 'rate-limited' });
    await gate.take('options');
    await gate.take('futures');
  });

  it('窗口过去后恢复', async () => {
    const { gate, advance } = clockGate(5);
    for (let i = 0; i < 5; i += 1) await gate.take('stocks');
    await expect(gate.take('stocks')).rejects.toMatchObject({ code: 'rate-limited' });
    advance(60_000);
    await gate.take('stocks');
  });

  it('目录翻页只占 limit - 1，并把等待记进预算', async () => {
    const { gate, sleeps } = clockGate(3);
    await gate.take('indices', 'catalog');
    await gate.take('indices', 'catalog');
    await gate.take('indices', 'catalog'); // 等满一个窗口后才拿到名额
    expect(sleeps).toEqual([60_000]);
  });

  it('penalize 让这个桶继续等一个窗口', async () => {
    const { gate } = clockGate(5);
    gate.penalize!('stocks');
    await expect(gate.take('stocks')).rejects.toMatchObject({ code: 'rate-limited' });
    await gate.take('options');
  });

  it('Infinity 等于不限（付费档）', async () => {
    const { gate, sleeps } = clockGate(Number.POSITIVE_INFINITY);
    for (let i = 0; i < 50; i += 1) await gate.take('stocks');
    expect(sleeps).toEqual([]);
    gate.penalize!('stocks');
    await expect(gate.take('stocks')).rejects.toMatchObject({ code: 'rate-limited' });
    await gate.take('options');
  });
});
