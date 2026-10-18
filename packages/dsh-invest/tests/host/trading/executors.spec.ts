import { describe, expect, it } from 'vitest';
import { createExecutorRegistry, type TradingExecutor } from '../../../src/host/trading/executors.ts';

const executor = (id: string): TradingExecutor => ({
  id,
  modes: ['paper'],
  async place() { return { id }; },
});

describe('executor registry', () => {
  it('registers, lists and disposes executors', () => {
    const registry = createExecutorRegistry();
    const dispose = registry.register(executor('paper'));
    expect(registry.get('paper')?.id).toBe('paper');
    expect(registry.list()).toHaveLength(1);
    dispose();
    expect(registry.get('paper')).toBeUndefined();
  });

  it('rejects empty and duplicate ids', () => {
    const registry = createExecutorRegistry();
    expect(() => registry.register(executor(''))).toThrow('id is required');
    registry.register(executor('paper'));
    expect(() => registry.register(executor('paper'))).toThrow('duplicate');
  });
});
