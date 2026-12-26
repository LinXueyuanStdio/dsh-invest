import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { modifyPrice } from '../src/modify.ts';

const ref = { clientOrderId: 'abc', venueOrderId: '42' };
const ticket = { ticker: 'IBM', clientOrderId: 'abc', side: 'buy' as const, qty: 2, price: 3 };
const order = {
  id: 42,
  tag: 'abc',
  type: 'limit',
  duration: 'day',
  class: 'equity',
  symbol: 'IBM',
  side: 'buy',
  quantity: 2,
  price: 3,
  status: 'open',
  exec_quantity: 0,
};
function fixture(...orders: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ order: orders.shift() }),
  }));
  return { fetch, credentials: { accountId: 'acc', accessToken: 'token' }, mode: 'testnet' as const, now: Date.now };
}
it('uses one PUT on the same day order and confirms the price and partial fill', async () => {
  const ctx = fixture(
    order,
    { id: 42, status: 'ok' },
    { ...order, price: 4, exec_quantity: 1, avg_fill_price: 3.8, status: 'partially_filled' },
  );
  expect(await modifyPrice(ctx, ref, ticket, 4)).toEqual({ status: 'open', filledQty: 1, avgPrice: 3.8 });
  expect(ctx.fetch.mock.calls.map((c) => c[1]?.method)).toEqual(['GET', 'PUT', 'GET']);
  expect(ctx.fetch.mock.calls[1]?.[1]?.body).toBe('type=limit&duration=day&price=4&tag=abc');
});
it('never resubmits an amendment when unconfirmed and never modifies a foreign or changing order', async () => {
  for (const patch of [
    { tag: 'other' },
    { symbol: 'MSFT' },
    { status: 'pending_cancel' },
    { price: 1 },
    { quantity: 5 },
  ]) {
    const ctx = fixture({ ...order, ...patch });
    await expect(modifyPrice(ctx, ref, ticket, 4)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledOnce();
  }
  const ctx = fixture(order, { id: 42, status: 'ok' }, order);
  await expect(modifyPrice(ctx, ref, ticket, 4)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(3);
});
