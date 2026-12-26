import { describe, expect, it } from 'vitest';
import {
  hostSupportsIntraday,
  setIntradaySupport,
} from '../../../src/client/chart/intraday-entry.ts';

describe('intraday entry table', () => {
  it('支持表：明确写 true 才放行', () => {
    const host = document.createElement('div');
    expect(hostSupportsIntraday(host)).toBe(false);
    setIntradaySupport(host, true);
    expect(hostSupportsIntraday(host)).toBe(true);
    setIntradaySupport(host, false);
    expect(hostSupportsIntraday(host)).toBe(false);
  });

  it('undefined host 不抛', () => {
    expect(() => setIntradaySupport(undefined, true)).not.toThrow();
    expect(hostSupportsIntraday(undefined)).toBe(false);
  });
});
