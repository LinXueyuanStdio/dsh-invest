import { it, expect } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';
function fixture(responses: unknown[]) {
  const ctx: BrokerContext = {
    now: () => 1700000000000,
    credentials: { accountId: 'abc', appKey: 'key', appSecret: 'secret' },
    mode: 'testnet',
    async fetch(url, init) {
      expect(new URL(url).host).toBe('api.sandbox.webull.com');
      expect(init?.headers?.['x-signature']).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      const body = responses.shift();
      return {
        status: 200,
        text: async () => JSON.stringify(body === 'echo' ? JSON.parse(init!.body!).new_orders[0] : body),
      };
    },
  };
  return ctx;
}
it('uses USD cash, refuses incorrect accounts and pages', async () => {
  const a = [{ account_id: 'abc', account_type: 'CASH' }],
    b = { account_currency_assets: [{ currency: 'USD', cash_balance: '120', settled_cash: '50' }] };
  expect(await driver.snapshot(fixture([a, b, []]))).toEqual({ cash: 120, availableCash: 50, positions: [] });
  await expect(driver.snapshot(fixture([[]]))).rejects.toThrow();
  await expect(driver.snapshot(fixture([a, b, { positions: [], has_more: true }]))).rejects.toThrow();
});
it('binds client ids to the account and confirms cancel after partial fill', async () => {
  const ctx = fixture(['echo']);
  const clientOrderId = 'local';
  const venueOrderId = await driver.place(ctx, { ticker: 'AAPL', side: 'buy', qty: 3, price: 1, clientOrderId });
  const ref = { clientOrderId, venueOrderId };
  const row = { client_order_id: venueOrderId, status: 'CANCELLED', filled_quantity: 2, filled_price: '1.0' };
  expect(await driver.cancel(fixture([{ ...row, status: 'PARTIALLY_FILLED' }, {}, row]), ref)).toBe(true);
  expect(await driver.status(fixture([{ orders: [row] }]), ref)).toEqual({
    status: 'canceled',
    filledQty: 2,
    avgPrice: 1,
  });
  await expect(driver.status(ctx, { ...ref, clientOrderId: 'other' })).rejects.toThrow();
});
it.each(['testnet', 'live'] as const)('routes Connect via %s without leaking personal credentials', async (mode) => {
  let calls = 0;
  const ctx: BrokerContext = {
    mode,
    now: Date.now,
    credentials: { accountId: 'abc', connectToken: 'access' },
    async fetch(url, init) {
      calls++;
      const host = mode === 'live' ? 'us-oauth-open-api.webull.com' : 'oauth-open-api.sandbox.webull.com';
      expect(url).toBe('https://' + host + '/trading/orders/place');
      expect(init?.headers?.Authorization).toBe('Bearer access');
      expect(init?.headers?.['x-app-key']).toBeUndefined();
      expect(init?.headers?.['x-signature']).toBeUndefined();
      return { status: 200, text: async () => JSON.stringify(JSON.parse(init!.body!).new_orders[0]) };
    },
  };
  const ticket = { ticker: 'AAPL', side: 'buy' as const, qty: 1, price: 10, clientOrderId: 'mine' };
  await expect(driver.place(ctx, ticket)).resolves.toMatch(/^[a-f0-9]{32}$/);
  await expect(
    driver.place({ ...ctx, credentials: { ...ctx.credentials, appKey: 'personal' } }, ticket),
  ).rejects.toThrow();
  expect(calls).toBe(1);
});

it('checks the owner and current state before cancellation, including terminal and unknown states', async () => {
  const clientOrderId = 'mine';
  const venueOrderId = await driver.place(fixture(['echo']), {
    ticker: 'AAPL',
    side: 'sell',
    qty: 3,
    price: 1,
    clientOrderId,
  });
  const ref = { clientOrderId, venueOrderId };
  const row = { client_order_id: venueOrderId, status: 'CANCELED', filled_quantity: 0 };
  for (const [status, canceled] of [
    ['CANCELED', true],
    ['OTHER', false],
  ] as const) {
    const ctx = fixture([{ ...row, status }]);
    await expect(driver.cancel(ctx, ref)).resolves.toBe(canceled);
  }
  await expect(driver.cancel(fixture([{ account_id: 'different', orders: [row] }]), ref)).rejects.toThrow();
  await expect(
    driver.status(fixture([{ ...row, status: 'FILLED', quantity: '3', filled_quantity: 1, filled_price: 1 }]), ref),
  ).rejects.toThrow();
});

it('distinguishes a matching rejection from an unrelated order response', async () => {
  const ticket = { ticker: 'AAPL', side: 'buy' as const, qty: 1, price: 10, clientOrderId: 'abc' };
  const client_order_id = await driver.place(fixture(['echo']), ticket);
  await expect(driver.place(fixture([{ client_order_id, status: 'REJECTED' }]), ticket)).rejects.toMatchObject({
    code: 'rejected',
  });
  await expect(driver.place(fixture([{ client_order_id, account_id: 'other' }]), ticket)).rejects.toThrow();
  await expect(
    driver.place(fixture([{ client_order_id: 'other', status: 'REJECTED' }]), ticket),
  ).rejects.not.toMatchObject({ code: 'rejected' });
});
