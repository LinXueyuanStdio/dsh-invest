import { createHmac } from 'node:crypto';
import type { BrokerContext } from 'dsh-invest-broker';
import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

it('accepts only whole common lots and authenticated replies', async () => {
  expect(driver.ticker('2330')).toBe('2330');
  expect(() => driver.ticker('005930')).toThrow();
  const fetch = vi.fn(async () => ({ status: 200, text: async () => '{}' }));
  const ctx = {
    mode: 'testnet' as const,
    credentials: { account: '6460-28', instance: 'test', port: '13001', secret: 'a'.repeat(64) },
    fetch,
    now: Date.now,
  };
  const ticket = { ticker: '2330', price: 50, side: 'sell' as const, clientOrderId: 'c', qty: 1 };
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await expect(driver.place(ctx, { ...ticket, qty: 1000 })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    'http://127.0.0.1:13001/broker',
    expect.objectContaining({
      body: expect.stringContaining('"provider":"fubon","mode":"testnet"'),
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
      expect(provider).toBe('fubon');
      expect(operation).toBe('snapshot');
      const payload = JSON.stringify({
        cash: 500,
        readOnly: true,
        positions: [{ ticker: '2330', qty: 1000, avgPrice: 32 }],
      });
      const signature = createHmac('sha256', Buffer.from(secret, 'hex'))
        .update(nonce + '.' + payload)
        .digest('hex');
      return { status: 200, text: async () => JSON.stringify({ payload, signature }) };
    },
  };
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('2330');
});
