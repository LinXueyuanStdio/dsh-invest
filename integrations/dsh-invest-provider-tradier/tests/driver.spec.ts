import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const balance = {
  balances: {
    account_number: 'VA12',
    account_type: 'cash',
    cash: { cash_available: 10 },
    total_cash: 15,
    total_equity: 35,
    long_market_value: 20,
    short_market_value: 0,
  },
};
const ref = { venueOrderId: '812', clientOrderId: 'client' };
const ticket = { ticker: 'AAPL', qty: 2, side: 'sell' as const, price: 12, clientOrderId: 'client' };
const order = {
  id: 812,
  class: 'equity',
  type: 'limit',
  duration: 'day',
  tag: 'client',
  status: 'partially_filled',
  exec_quantity: 1,
  avg_fill_price: 13,
};
function context(...rows: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify(rows.shift()),
  }));
  return { mode: 'testnet' as const, now: Date.now, credentials: { accountId: 'VA12', accessToken: 'sample' }, fetch };
}

it('reads single positions and checks the account and market value', async () => {
  const ctx = context(balance, { positions: { position: { symbol: 'AAPL', quantity: 2, cost_basis: 18 } } });
  expect(await driver.snapshot(ctx)).toEqual({
    cash: 15,
    availableCash: 10,
    equity: 35,
    positions: [{ ticker: 'AAPL', qty: 2, avgPrice: 9 }],
  });
  await expect(driver.snapshot(context(balance, { positions: 'null' }))).rejects.toThrow();
  const bad = context({ balances: { ...balance.balances, account_number: 'other' } });
  await expect(driver.place(bad, ticket)).rejects.toThrow();
  expect(bad.fetch).toHaveBeenCalledTimes(1);
});
it('places a day equity order once and checks execution on cancellation', async () => {
  const ctx = context(
    balance,
    { order: { id: 812, status: 'ok' } },
    { order },
    { order: { id: 812, status: 'pending_cancel' } },
    { order },
    { order: { ...order, status: 'canceled' } },
  );
  expect(await driver.place(ctx, ticket)).toBe('812');
  expect(ctx.fetch.mock.calls[1]?.[0]).toBe('https://sandbox.tradier.com/v1/accounts/VA12/orders');
  expect(Object.fromEntries(new URLSearchParams(ctx.fetch.mock.calls[1]?.[1]?.body))).toEqual({
    class: 'equity',
    symbol: 'AAPL',
    side: 'sell',
    type: 'limit',
    price: '12',
    quantity: '2',
    duration: 'day',
    tag: 'client',
  });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls[3]?.[1]?.method).toBe('DELETE');
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 1, avgPrice: 13 });
});
it('rejects malformed IDs and refusals in a successful HTTP response', async () => {
  await expect(driver.place(context(balance, { errors: { error: 'denied' } }), ticket)).rejects.toThrow();
  await expect(driver.status(context({ order: { ...order, id: 123 } }), ref)).rejects.toThrow();
  expect(() => driver.ticker('AAPL240719C00100000')).toThrow();
});

it('keeps a large order ID intact on the live endpoint with offline transport', async () => {
  const ctx = context(balance);
  ctx.fetch.mockImplementationOnce(async () => ({ status: 200, text: async () => JSON.stringify(balance) }));
  ctx.fetch.mockImplementationOnce(async () => ({
    status: 200,
    text: async () => '{"order":{"id":9223372036854775807,"status":"ok"}}',
  }));
  expect(await driver.place({ ...ctx, mode: 'live' }, ticket)).toBe('9223372036854775807');
  expect(ctx.fetch.mock.calls[1]?.[0]).toBe('https://api.tradier.com/v1/accounts/VA12/orders');
});

it('requires the submitted tag before cancel and does not repeat a pending request', async () => {
  for (const tag of [undefined, 'other']) {
    const ctx = context({ order: { ...order, tag } });
    await expect(driver.cancel(ctx, ref)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(1);
  }
  const ctx = context({ order: { ...order, status: 'pending_cancel' } });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
});

it('keeps pending cancellation open and preserves confirmed cancellation without another DELETE', async () => {
  const pending = { order: { ...order, status: 'pending_cancel' } };
  const ctx = context(pending, pending, { order: { ...order, status: 'canceled' } });
  expect(await driver.status(ctx, ref)).toMatchObject({ status: 'open', filledQty: 1 });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(ctx.fetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  await expect(driver.place(context(balance, { order: { status: 'rejected' } }), ticket)).rejects.toMatchObject({
    code: 'rejected',
  });
});

it('reads tagged session orders, handles single rows and refuses ambiguous batches', async () => {
  const row = { ...order, symbol: 'IBM', side: 'buy', quantity: 3, price: 14 };
  const ctx = context(balance, { orders: { order: row } });
  expect(await driver.openOrders!(ctx)).toEqual([
    {
      venueOrderId: '812',
      clientOrderId: 'client',
      ticker: 'IBM',
      side: 'buy',
      qty: 3,
      price: 14,
      type: 'limit',
      filledQty: 1,
      filledNotional: 13,
    },
  ]);
  expect(ctx.fetch.mock.calls[1]?.[0]).toContain('/accounts/VA12/orders?includeTags=true&limit=1000&page=1');
  for (const orders of [
    { order: [row, row] },
    { order: { ...row, status: 'mystery' } },
    { order: { ...row, account_number: 'other' } },
    undefined,
  ]) {
    await expect(driver.openOrders!(context(balance, { orders }))).rejects.toThrow();
  }
});

it.each([
  ['market', undefined, 'market'],
  ['market', 10, 'stop'],
  ['limit', 10, 'stop_limit'],
] as const)(
  'submits %s with trigger %s without converting reference prices into limits',
  async (type, stopPrice, expected) => {
    const ctx = context(balance, { order: { id: 123, status: 'ok' } });
    await driver.place(ctx, { ...ticket, type, stopPrice });
    const form = new URLSearchParams(ctx.fetch.mock.calls[1]?.[1]?.body);
    expect(form.get('type')).toBe(expected);
    expect(form.get('price')).toBe(type === 'limit' ? '12' : null);
    expect(form.get('stop')).toBe(stopPrice === undefined ? null : String(stopPrice));
  },
);
