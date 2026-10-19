import { describe, expect, test, vi } from 'vitest';
import { apply } from '../../../src/index.ts';
import { createBacktestEngineRegistry, createBuiltinBacktestEngine } from '../../../src/host/backtest/engines.ts';

describe('backtest engine registry', () => {
  test('registers, finds by sources, lists info, and unregisters', () => {
    const registry = createBacktestEngineRegistry();
    const dispose = registry.register(createBuiltinBacktestEngine());
    expect(registry.list()).toEqual([createBuiltinBacktestEngine().info]);
    expect(registry.get('builtin:simple')?.info.label).toBe('Built-in spot');
    expect(registry.find(['BINANCE'])?.info.id).toBe('builtin:simple');
    expect(registry.find(['BINANCE', 'HYPERLIQUID'])).toBeUndefined();
    expect(registry.find([])).toBeUndefined();
    dispose();
    expect(registry.list()).toEqual([]);
  });

  test('rejects duplicate ids and isolates a throwing subscriber', () => {
    const warn = vi.fn();
    const registry = createBacktestEngineRegistry(warn);
    registry.register(createBuiltinBacktestEngine());
    expect(() => registry.register(createBuiltinBacktestEngine())).toThrow();
    registry.subscribe(() => { throw new Error('listener down'); });
    expect(() => registry.register({ ...createBuiltinBacktestEngine(), info: { ...createBuiltinBacktestEngine().info, id: 'another' } })).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });

  test('builtin estimate rejects uncovered sources and returns local costs', async () => {
    const engine = createBuiltinBacktestEngine();
    await expect(engine.estimate({ sources: ['NASDAQ'] })).rejects.toThrow('does not cover');
    await expect(engine.estimate({ sources: ['BINANCE'] })).resolves.toMatchObject({ feeBps: 10, slippageBps: 5, fundingBps: 0 });
  });
});

describe('apply provides investBacktestEngines', () => {
  test('the provided registry contains the builtin engine', () => {
    const provided: Array<{ name: string; value: unknown }> = [];
    const ctx = {
      effect(fn: () => void) { fn(); },
      provide(name: string, value: unknown) { provided.push({ name, value }); },
      inject() { return { dispose() { /* none */ } }; },
    };
    apply(ctx as never);
    const service = provided.find((one) => one.name === 'investBacktestEngines');
    expect(service).toBeDefined();
    const registry = service?.value as ReturnType<typeof createBacktestEngineRegistry>;
    expect(registry.list().map((engine) => engine.id)).toEqual(['builtin:simple']);
  });
});
