import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('sends an XTP test order only to its own authenticated test session, never retries', async () => {
  const fetch = vi.fn(async () => { throw new Error('timeout'); });
  const credentials = { account: '00123', instance: 'test1', secret: 'd'.repeat(64), port: '18880' };
  const order = { clientOrderId: 'one', qty: 100, price: 12.35, side: 'buy' as const, ticker: '600000' };
  await expect(driver.place({ mode: 'testnet', now: Date.now, credentials, fetch }, order)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:18880/broker', expect.objectContaining({
    body: expect.stringContaining('"provider":"xtp","mode":"testnet","account":"00123"'),
  }));
  expect(JSON.stringify(fetch.mock.calls)).toContain('600000.SH');
});
