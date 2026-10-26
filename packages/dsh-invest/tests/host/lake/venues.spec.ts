import { describe, expect, it } from 'vitest';
import { createVenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import type { BarSource } from '../../../src/host/lake/venues/types.ts';
import { bar } from '../../../src/host/lake/types.ts';

function driver(id: string, marketTypes: string[] = ['usdm']): BarSource {
  return {
    id,
    marketTypes,
    kinds: ['trade'],
    limits: { weightPerMinute: 100, cost: () => 1 },
    listInstruments: async () => [],
    fetchBars: async () => ({ records: [bar(1, 1, 1, 1, 1)] }),
    classifyError: () => ({ kind: 'fatal' }),
  };
}

describe('lake venue registry', () => {
  it('注册后可查可列', () => {
    const registry = createVenueRegistry();
    registry.register(driver('binance'));
    expect(registry.get('binance', 'usdm')?.id).toBe('binance');
    expect(registry.get('binance', 'spot')).toBeUndefined();
    expect(registry.list()).toHaveLength(1);
  });

  it('重复注册抛错', () => {
    const registry = createVenueRegistry();
    registry.register(driver('binance'));
    expect(() => registry.register(driver('binance'))).toThrow(/重复注册/);
  });

  it('marketTypes 为空抛错', () => {
    const registry = createVenueRegistry();
    expect(() => registry.register(driver('empty', []))).toThrow();
  });
});
