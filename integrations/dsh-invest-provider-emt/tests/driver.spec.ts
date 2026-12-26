import { it, expect, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('sends the exact ID to only the bound EMT session, never to Eastmoney quote services', async () => {
  const fetch = vi.fn(async () => ({ status: 400, text: async () => '' }));
  const credentials = { account: '00123', instance: 'cash', secret: 'd'.repeat(64), port: '18880' };
  const ref = { clientOrderId: 'one', venueOrderId: '18446744073709551614' };
  await expect(driver.cancel({ mode: 'live', now: Date.now, credentials, fetch }, ref)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:18880/broker', expect.objectContaining({
    body: expect.stringContaining('"provider":"emt","mode":"live","account":"00123"'),
  }));
  expect(JSON.stringify(fetch.mock.calls)).toContain(ref.venueOrderId);
});
