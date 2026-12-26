import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const summary = {
  id: 123,
  currency: 'USD',
  cash: { availableToTrade: 8, inPies: 1, reservedForOrders: 1 },
  totalValue: 20,
};
const order = {
  id: 4040,
  currency: 'USD',
  side: 'SELL',
  ticker: 'AAPL_US_EQ',
  type: 'LIMIT',
  timeInForce: 'DAY',
  initiatedFrom: 'API',
  strategy: 'QUANTITY',
  filledQuantity: -2,
  status: 'CANCELLED',
};
const ticket = { ticker: 'AAPL', clientOrderId: 'client', qty: 3, price: 10, side: 'sell' as const };
const ref = { venueOrderId: '4040', clientOrderId: 'client' };
function context(...rows: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => {
    const row = rows.shift();
    return { status: row === 404 ? 404 : 200, text: async () => JSON.stringify(row) ?? '' };
  });
  return {
    mode: 'testnet' as const,
    now: Date.now,
    credentials: { accountId: '123', apiKey: 'a', apiSecret: 'b' },
    fetch,
  };
}
it('maps instruments and signs sell quantities after account verification', async () => {
  const ctx = context(
    summary,
    [
      {
        instrument: { currency: 'USD', ticker: 'AAPL_US_EQ' },
        quantity: 4,
        quantityAvailableForTrading: 3,
        averagePricePaid: 10,
      },
    ],
    { ...order, status: 'NEW' },
  );
  expect(await driver.snapshot(ctx)).toEqual({
    cash: 10,
    availableCash: 8,
    equity: 20,
    positions: [{ ticker: 'AAPL', qty: 4, avgPrice: 10, availableQty: 3 }],
  });
  expect(await driver.place(ctx, ticket)).toBe('4040');
  const post = ctx.fetch.mock.calls[2];
  expect(post?.[0]).toBe('https://demo.trading212.com/api/v0/equity/orders/limit');
  expect(post?.[1]?.headers?.Authorization).toBe('Basic YTpi');
  expect(JSON.parse(post?.[1]?.body ?? '')).toEqual({
    ticker: 'AAPL_US_EQ',
    timeValidity: 'DAY',
    quantity: -3,
    limitPrice: 10,
  });
});
it('blocks wrong accounts and unsupported currencies', async () => {
  for (const row of [
    { ...summary, id: 88 },
    { ...summary, currency: 'EUR' },
  ]) {
    const ctx = context(row);
    await expect(driver.place(ctx, ticket)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(1);
  }
});
it('checks history after pending order disappears and reconciles fills across pages', async () => {
  const fill = { id: 1, type: 'TRADE', price: 12, quantity: -1 };
  const first = { items: [{ order, fill }], nextPagePath: '/api/v0/equity/history/orders?cursor=2&limit=50' };
  const second = { items: [{ order, fill: { ...fill, id: 2, price: 14 } }], nextPagePath: null };
  const ctx = context(summary, 404, first, second);
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', avgPrice: 13, filledQty: 2 });
  await expect(
    driver.status(context(summary, 404, { ...first, nextPagePath: 'https://example.com' }), ref),
  ).rejects.toThrow();
});
it('does not mistake accepted cancel for confirmation', async () => {
  const ctx = context(summary, [{ ...order, status: 'NEW', filledQuantity: 0 }], undefined, {
    ...order,
    status: 'CANCELLING',
    filledQuantity: 0,
  });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls[2]?.[1]?.method).toBe('DELETE');
});

it('checks the active order before cancellation and never reuses a snapshot after a write', async () => {
  const wrong = context(summary, [{ ...order, status: 'NEW', type: 'MARKET' }]);
  await expect(driver.cancel(wrong, ref)).rejects.toThrow();
  expect(wrong.fetch).toHaveBeenCalledTimes(2);
  const ctx = context(summary, [], { ...order, status: 'NEW' }, { ...summary, id: 987 });
  await driver.snapshot(ctx);
  expect(await driver.place(ctx, ticket)).toBe('4040');
  await expect(driver.place(ctx, { ...ticket, clientOrderId: 'new' })).rejects.toThrow();
  expect(ctx.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});

it('invalidates the account check if a key is replaced', async () => {
  const ctx = context(summary, [], { ...summary, id: 987 });
  await driver.snapshot(ctx);
  ctx.credentials.apiKey = 'another';
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  expect(ctx.fetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

it('will not cancel a manual, non-day or non-US order with the same ID', async () => {
  for (const other of [{ ticker: 'VOD_EQ' }, { initiatedFrom: 'WEB' }, { timeInForce: 'GOOD_TILL_CANCEL' }]) {
    const ctx = context(summary, [{ ...order, status: 'NEW', ...other }]);
    await expect(driver.cancel(ctx, ref)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  }
});
