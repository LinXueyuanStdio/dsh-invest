import { createHmac } from 'node:crypto';
import type { BrokerContext } from 'dsh-invest-broker';
import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('blocks simulation and rejects nonstandard orders before reaching Shioaji', async () => {
  const fetch = vi.fn();
  const ctx = {
    mode: 'live' as const,
    now: Date.now,
    credentials: { account: '9A00-0123', instance: 'test', port: '13000', secret: '1'.repeat(64) },
    fetch,
  };
  await expect(driver.snapshot({ ...ctx, mode: 'testnet' })).rejects.toThrow();
  const order = { ticker: '2330', qty: 1000, side: 'buy' as const, price: 45, clientOrderId: 'x' };
  await expect(driver.place(ctx, { ...order, ticker: 'AAPL' })).rejects.toThrow();
  await expect(driver.place(ctx, { ...order, qty: 999 })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValue({ status: 401, text: async () => '' });
  await expect(driver.place(ctx, order)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    'http://127.0.0.1:13000/broker',
    expect.objectContaining({
      body: expect.stringContaining('"provider":"shioaji","mode":"live"'),
    }),
  );
});

it('accepts the signed account snapshot produced by the local adapter', async () => {
  const secret = 'a'.repeat(64);
  const ctx: BrokerContext = {
    mode: 'live',
    now: Date.now,
    credentials: { account: 'branch-01', instance: 'one', port: '12345', secret },
    async fetch(_url, init) {
      const { nonce, operation, provider } = JSON.parse(init!.body!);
      expect(provider).toBe('shioaji');
      expect(operation).toBe('snapshot');
      const payload = JSON.stringify({
        cash: 500,
        readOnly: true,
        positions: [{ ticker: '2890', qty: 1000, avgPrice: 32 }],
      });
      const signature = createHmac('sha256', Buffer.from(secret, 'hex'))
        .update(nonce + '.' + payload)
        .digest('hex');
      return { status: 200, text: async () => JSON.stringify({ payload, signature }) };
    },
  };
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('2890');
});
