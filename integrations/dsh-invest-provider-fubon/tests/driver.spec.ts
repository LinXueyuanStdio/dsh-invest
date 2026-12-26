import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('accepts only whole common lots and authenticated replies', async () => {
  expect(driver.ticker('2330')).toBe('2330');
  expect(() => driver.ticker('005930')).toThrow();
  const fetch = vi.fn(async () => ({ status: 200, text: async () => '{}' }));
  const ctx = { mode: 'testnet' as const, credentials: { account: '6460-28', instance: 'test', port: '13001', secret: 'a'.repeat(64) }, fetch, now: Date.now };
  const ticket = { ticker: '2330', price: 50, side: 'sell' as const, clientOrderId: 'c', qty: 1 };
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await expect(driver.place(ctx, { ...ticket, qty: 1000 })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:13001/broker', expect.objectContaining({
    body: expect.stringContaining('"provider":"fubon","mode":"testnet"'),
  }));
});
