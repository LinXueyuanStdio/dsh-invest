import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';
import type { BrokerContext } from 'dsh-invest-broker';

const account = { AccountID: 'SIM12', AccountType: 'Cash', Currency: 'USD', Status: 'Active' };
const accounts = { Accounts: [account] };
const ref = { clientOrderId: 'sample', venueOrderId: '99' };
const order = {
  AccountID: 'SIM12',
  OrderID: '99',
  Currency: 'USD',
  OrderType: 'Limit',
  Duration: 'DAY',
  Legs: [{ AssetType: 'STOCK', ExecQuantity: '1' }],
  Status: 'FPR',
  FilledPrice: '208.1',
};
const ticket = { ticker: 'MSFT', qty: 2, price: 210, side: 'buy' as const, clientOrderId: 'sample' };
function context(...data: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify(data.shift()),
  }));
  return {
    mode: 'testnet' as const,
    credentials: { accessToken: 'example', accountId: 'SIM12' },
    now: Date.now,
    fetch,
  };
}
it('checks active cash account, balance and positions, including nested errors', async () => {
  const balances = { Balances: [{ ...account, Equity: '10', CashBalance: '8', BuyingPower: '7' }] };
  const pos = {
    ...account,
    LongShort: 'Long',
    AssetType: 'STOCK',
    Symbol: 'IBM',
    Quantity: '1',
    AveragePrice: '2',
    Last: '3',
  };
  expect(await driver.snapshot(context(accounts, balances, { Positions: [pos] }))).toEqual({
    cash: 8,
    availableCash: 7,
    equity: 10,
    positions: [{ ticker: 'IBM', qty: 1, avgPrice: 2, markPrice: 3 }],
  });
  await expect(driver.snapshot(context(accounts, balances, { Positions: [], Errors: [{}] }))).rejects.toThrow();
  await expect(driver.place(context({ Accounts: [{ ...account, AccountType: 'Margin' }] }), ticket)).rejects.toThrow();
});
it('routes to SIM, submits once and preserves the client identifier for deduplication', async () => {
  const ctx = context(accounts, { Orders: [{ OrderID: '99' }] });
  expect(await driver.place(ctx, ticket)).toBe('99');
  expect(ctx.fetch.mock.calls[1]?.[0]).toBe('https://sim-api.tradestation.com/v3/orderexecution/orders');
  expect(JSON.parse(ctx.fetch.mock.calls[1]?.[1]?.body ?? '')).toMatchObject({
    TimeInForce: { Duration: 'DAY' },
    AccountID: 'SIM12',
    TradeAction: 'BUY',
    OrderType: 'Limit',
    LimitPrice: '210',
    OrderConfirmID: expect.stringMatching(/^[a-f0-9]{22}$/),
  });
  await expect(
    driver.place(context(accounts, { Orders: [{ OrderID: '99', Error: 'failed' }] }), ticket),
  ).rejects.toThrow();
});
it('checks ownership before cancel and distinguishes live and terminal partial fills', async () => {
  const live = { Orders: [order] };
  const partial = { Orders: [{ ...order, Status: 'FLP' }] };
  const ctx = context(live, live, { OrderID: '99' }, partial, partial);
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 208.1 });
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(ctx.fetch.mock.calls[2]?.[1]?.method).toBe('DELETE');
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 1, avgPrice: 208.1 });
  const other = context({ Orders: [{ ...order, AccountID: 'other' }] });
  await expect(driver.cancel(other, ref)).rejects.toThrow();
  expect(other.fetch).toHaveBeenCalledTimes(1);
});

it('keeps unknown statuses distinct from a fill and uses the live origin for live reads', async () => {
  const ctx = context({ Orders: [{ ...order, Status: 'OTHER' }] });
  expect(await driver.status({ ...ctx, mode: 'live' }, ref)).toEqual({
    status: 'unknown',
    filledQty: 1,
    avgPrice: 208.1,
  });
  expect(ctx.fetch.mock.calls[0]?.[0]).toBe('https://api.tradestation.com/v3/brokerage/accounts/SIM12/orders/99');
});

it('does not repeat a cancel already sent to the exchange', async () => {
  const ctx = context({ Orders: [{ ...order, Status: 'UCN' }] });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
});

it('uses only the current preflight and distinguishes explicit refusal from ambiguous submission', async () => {
  const ctx = context(
    accounts,
    { Balances: [{ ...account, Equity: '10', CashBalance: '8', BuyingPower: '7' }] },
    { Positions: [] },
    { Orders: [], Errors: [{ Error: 'FAILED' }] },
  );
  const balance = await driver.snapshot(ctx);
  await expect(driver.place(ctx, ticket, { context: ctx, balance })).rejects.toMatchObject({ code: 'rejected' });
  expect(ctx.fetch.mock.calls.filter(([url]) => url.endsWith('/brokerage/accounts'))).toHaveLength(1);
  const conflict = context(accounts, { Orders: [{ OrderID: '99' }], Errors: [{ Error: 'FAILED' }] });
  await expect(driver.place(conflict, ticket)).rejects.not.toMatchObject({ code: 'rejected' });
});

it('pages active orders using opaque tokens, checks ownership and passes duration', async () => {
  const row = {
    ...order,
    LimitPrice: '210',
    Legs: [{ ...order.Legs[0], Symbol: 'MSFT', BuyOrSell: 'Buy', QuantityOrdered: '2', QuantityRemaining: '1' }],
  };
  const page = { Orders: [row], NextToken: 'a+b=' };
  const ctx = context(page, { Orders: [] });
  expect(await driver.openOrders!(ctx)).toEqual([
    { venueOrderId: '99', ticker: 'MSFT', side: 'buy', qty: 2, price: 210, filledQty: 1, filledNotional: 208.1 },
  ]);
  expect(new URL(ctx.fetch.mock.calls[1]![0]).searchParams.get('nextToken')).toBe('a+b=');
  await expect(driver.openOrders!(context(page, page))).rejects.toThrow();
  await expect(driver.openOrders!(context({ Orders: [{ ...row, AccountID: 'wrong' }] }))).rejects.toThrow();
  const place = context(accounts, { Orders: [{ OrderID: '99' }] });
  await driver.place(place, { ...ticket, timeInForce: 'IOC' });
  expect(JSON.parse(place.fetch.mock.calls[1]![1]!.body!).TimeInForce.Duration).toBe('IOC');
});
