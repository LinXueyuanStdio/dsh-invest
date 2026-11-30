import { describe, expect, it } from 'vitest';
import { retryDelayMs } from '../../../src/host/catalog/backoff.ts';

const flat = (): number => 0.5;

describe('retryDelayMs', () => {
  it('上游错误从 1 分钟指数翻倍', () => {
    expect(retryDelayMs({ failures: 1, code: 'upstream-error', random: flat })).toBe(60_000);
    expect(retryDelayMs({ failures: 2, code: 'upstream-error', random: flat })).toBe(120_000);
    expect(retryDelayMs({ failures: 3, code: 'upstream-error', random: flat })).toBe(240_000);
  });

  it('配置类错误固定 30 分钟，限速 15 分钟', () => {
    expect(retryDelayMs({ failures: 1, code: 'not-covered', random: flat })).toBe(30 * 60_000);
    expect(retryDelayMs({ failures: 9, code: 'unconfigured', random: flat })).toBe(30 * 60_000);
    expect(retryDelayMs({ failures: 1, code: 'rate-limited', random: flat })).toBe(15 * 60_000);
  });

  it('封顶 6 小时，并带 ±20% 抖动', () => {
    expect(retryDelayMs({ failures: 30, code: 'upstream-error', random: flat })).toBe(6 * 60 * 60_000);
    expect(retryDelayMs({ failures: 1, code: 'upstream-error', random: () => 0 })).toBe(60_000);
    expect(retryDelayMs({ failures: 1, code: 'upstream-error', random: () => 1 })).toBe(72_000);
  });
});
