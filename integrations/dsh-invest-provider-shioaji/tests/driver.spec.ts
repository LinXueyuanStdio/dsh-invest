import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('blocks simulation and rejects nonstandard orders before reaching Shioaji', async () => {
  const fetch = vi.fn();
  const ctx = { mode: 'live' as const, now: Date.now, credentials: { account: '9A00-0123', instance: 'test', port: '13000', secret: '1'.repeat(64) }, fetch };
  await expect(driver.snapshot({ ...ctx, mode: 'testnet' })).rejects.toThrow();
  const order = { ticker: '2330', qty: 1000, side: 'buy' as const, price: 45, clientOrderId: 'x' };
  await expect(driver.place(ctx, { ...order, ticker: 'AAPL' })).rejects.toThrow();
  await expect(driver.place(ctx, { ...order, qty: 999 })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValue({ status: 401, text: async () => '' });
  await expect(driver.place(ctx, order)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:13000/broker', expect.objectContaining({
    body: expect.stringContaining('"provider":"shioaji","mode":"live"'),
  }));
});
