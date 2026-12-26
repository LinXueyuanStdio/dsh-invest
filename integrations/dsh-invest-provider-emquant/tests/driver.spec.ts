import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('does not treat a strategy backtest as broker simulation', async () => {
  const fetch = vi.fn();
  const credentials = { instance: 'strategy', account: 'account-id', port: '12345', secret: '1'.repeat(64) };
  await expect(driver.snapshot({ credentials, fetch, now: Date.now, mode: 'testnet' })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(driver.ticker('301001.SZ')).toBe('301001.SZ');
  expect(() => driver.ticker('000001.SH')).toThrow();
});
