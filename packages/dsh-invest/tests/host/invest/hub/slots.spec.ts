import { describe, expect, it, vi } from 'vitest';
import { createSlotTable } from '../../../../src/host/invest/hub/slots.ts';

const spec = (key: string) => ({ key, series: { venue: 'x', family: 'spot' as const, symbol: 'BTCUSDT', timeframe: '1m' as const }, channel: 'bars' as const });

function driver() {
  return {
    ready: Promise.resolve(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    frames: (async function* () {})() as AsyncIterable<never>,
    close: vi.fn(async () => {}),
  };
}

describe('SlotTable', () => {
  it('0→1 建连并订阅；同一 connKey 的第二条订阅复用 driver', async () => {
    const one = driver();
    const connect = vi.fn(async () => one);
    const table = createSlotTable({ connect: connect as never, port: { fetchJson: vi.fn() } as never, schedule: () => () => {} });
    const a = await table.subscribe('x#public', [spec('a')]);
    const b = await table.subscribe('x#public', [spec('b')]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(one.subscribe).toHaveBeenCalledTimes(2);
    a.stop(); b.stop();
  });

  it('1→0 延后 graceMs 才 close；宽限内再来订阅复用', async () => {
    vi.useFakeTimers();
    const one = driver();
    const table = createSlotTable({
      connect: async () => one,
      port: {} as never,
      schedule: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
      graceMs: 1000,
    });
    const a = await table.subscribe('x#public', [spec('a')]);
    a.stop();
    expect(one.close).not.toHaveBeenCalled();
    const b = await table.subscribe('x#public', [spec('b')]);
    vi.advanceTimersByTime(1000);
    expect(one.close).not.toHaveBeenCalled();
    b.stop();
    vi.advanceTimersByTime(1000);
    expect(one.close).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('stop 幂等；unsubscribe 只在支持时调用', async () => {
    const one = driver();
    const table = createSlotTable({ connect: async () => one, port: {} as never, schedule: () => () => {} });
    const a = await table.subscribe('x#public', [spec('a')]);
    a.stop(); a.stop();
    expect(one.unsubscribe).toHaveBeenCalledTimes(1);

    const two = { ...driver(), unsubscribe: undefined };
    const table2 = createSlotTable({ connect: async () => two, port: {} as never, schedule: () => () => {} });
    const b = await table2.subscribe('x#public', [spec('b')]);
    expect(() => b.stop()).not.toThrow();
  });

  it('onDriver 在 ready 后调用；closeAll 关闭所有 slot', async () => {
    const one = driver();
    const seen: string[] = [];
    const table = createSlotTable({
      connect: async () => one,
      port: {} as never,
      schedule: () => () => {},
      onDriver: (key) => seen.push(key),
    });
    const a = await table.subscribe('x#public', [spec('a')]);
    expect(seen).toEqual(['x#public']);
    await table.closeAll();
    expect(one.close).toHaveBeenCalledTimes(1);
    a.stop();
  });

  it('带工作区的 slot：宽限到点按 slotKey 关闭，不会因为 key 不同而泄漏', async () => {
    const one = driver();
    const timers: Array<() => void> = [];
    const table = createSlotTable({
      connect: async () => one,
      port: {} as never,
      schedule: (fn) => { timers.push(fn); return () => {}; },
      graceMs: 1000,
    });
    const slotKey = 'ws\u0000x#public';
    const a = await table.subscribe('x#public', [spec('a')], slotKey);
    expect(table.refs(slotKey)).toBe(1);
    a.stop();
    expect(timers).toHaveLength(1);
    timers[0]!();
    await vi.waitFor(() => expect(one.close).toHaveBeenCalledTimes(1));
    expect(table.refs(slotKey)).toBe(0);
  });

  it('同一 spec 的两条订阅：先走一个不退订，最后一个走才退订', async () => {
    const one = driver();
    const table = createSlotTable({ connect: async () => one, port: {} as never, schedule: () => () => {} });
    const a = await table.subscribe('x#public', [spec('same')]);
    const b = await table.subscribe('x#public', [spec('same')]);
    expect(one.subscribe).toHaveBeenCalledTimes(1);

    a.stop();
    expect(one.unsubscribe).not.toHaveBeenCalled();
    b.stop();
    expect(one.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
