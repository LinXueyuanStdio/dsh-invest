import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('accepts regular mainland stocks and requires the exact exchange', () => {
  expect(driver.ticker('600000')).toBe('600000.SH');
  expect(driver.ticker('000001.sz')).toBe('000001.SZ');
  for (const invalid of ['000001.SH', '600000.SZ', '510300.SH', '688001.SH', 'AAPL']) {
    expect(() => driver.ticker(invalid)).toThrow();
  }
});

it('never maps a testnet request to a MiniQMT live terminal', async () => {
  const fetch = vi.fn();
  await expect(driver.snapshot({ mode: 'testnet', credentials: {}, now: Date.now, fetch })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
