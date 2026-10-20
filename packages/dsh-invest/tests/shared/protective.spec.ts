import { describe, expect, it } from 'vitest';
import { protectiveCrossed } from '../../src/shared/trading/index.ts';

describe('protectiveCrossed', () => {
  it('does not fire on the first observation', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, undefined, 121)).toBe(false);
  });

  it('fires only on a crossing, including the exact trigger', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 119, 120)).toBe(true);
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 120, 121)).toBe(false);
    expect(protectiveCrossed({ triggerPrice: 80, direction: 'below' }, 81, 80)).toBe(true);
    expect(protectiveCrossed({ triggerPrice: 80, direction: 'below' }, 80, 79)).toBe(false);
  });

  it('rejects non-finite prices', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 119, Number.NaN)).toBe(false);
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, Number.NaN, 120)).toBe(false);
  });
});
