import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const account = {
  AccountKey: 'XYZ==',
  AccountId: 'AB',
  ClientKey: 'CD==',
  Currency: 'USD',
  Active: true,
  IsMarginTradingAllowed: false,
};
const balance = { Currency: 'USD', CashBalance: 8, CashAvailableForTrading: 5, TotalValue: 20 };
const stock = { Uic: 123, AssetType: 'Stock', CurrencyCode: 'USD', IsTradable: true };
const ref = { venueOrderId: '456', clientOrderId: 'test' };
const ticket = { ticker: '123', side: 'sell' as const, qty: 2, price: 8, clientOrderId: 'test' };
const activity = {
  AccountId: 'AB',
  AssetType: 'Stock',
  OrderId: '456',
  ExternalReference: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd1',
  Status: 'Fill',
  SubStatus: 'Confirmed',
  FilledAmount: 1,
  AveragePrice: 9,
};
function context(...data: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify(data.shift()),
  }));
  return {
    mode: 'testnet' as const,
    credentials: { accessToken: 'example', accountKey: 'XYZ==' },
    now: Date.now,
    fetch,
  };
}
it('scopes net positions to an account and rejects paginated results', async () => {
  const position = {
    NetPositionBase: { AccountId: 'AB', ...stock, Amount: 2, CanBeClosed: true },
    DisplayAndFormat: { Currency: 'USD' },
    NetPositionView: { AverageOpenPrice: 6, CurrentPrice: 7 },
  };
  const ctx = context(account, balance, { Data: [position], __count: 1 });
  expect(await driver.snapshot(ctx)).toEqual({
    cash: 8,
    availableCash: 5,
    equity: 20,
    positions: [{ ticker: '123', qty: 2, availableQty: 2, avgPrice: 6, markPrice: 7 }],
  });
  expect(new URL(ctx.fetch.mock.calls[2]![0]).searchParams.get('AccountKey')).toBe('XYZ==');
  await expect(driver.snapshot(context(account, balance, { Data: [], __next: 'more' }))).rejects.toThrow();
});
it('binds Stock UIC, account, currency and execution mode', async () => {
  const ctx = context(account, stock, { OrderId: '456' });
  expect(await driver.place(ctx, ticket)).toBe('456');
  expect(ctx.fetch.mock.calls[2]?.[0]).toBe('https://gateway.saxobank.com/sim/openapi/trade/v2/orders');
  expect(JSON.parse(ctx.fetch.mock.calls[2]?.[1]?.body ?? '')).toMatchObject({
    AccountKey: 'XYZ==',
    Uic: 123,
    AssetType: 'Stock',
    BuySell: 'Sell',
    OrderDuration: { DurationType: 'DayOrder' },
    OrderPrice: 8,
    ManualOrder: false,
  });
  await expect(driver.place(context({ ...account, IsMarginTradingAllowed: true }), ticket)).rejects.toThrow();
  await expect(driver.place(context(account, { ...stock, CurrencyCode: 'EUR' }), ticket)).rejects.toThrow();
  await expect(driver.place(context(account, stock, { OrderId: '456', ErrorInfo: {} }), ticket)).rejects.toThrow();
});
it('requires confirmed cancellation and preserves cumulative fills', async () => {
  const canceled = { ...activity, Status: 'Cancelled' };
  const ctx = context(
    account,
    { Data: [activity] },
    { Orders: [{ OrderId: '456' }] },
    { Data: [{ ...canceled, SubStatus: 'Requested' }] },
    account,
    { Data: [canceled] },
  );
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls[2]?.[1]?.method).toBe('DELETE');
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 1, avgPrice: 9 });
  await expect(driver.status(context(account, { Data: [{ ...activity, AccountId: 'other' }] }), ref)).rejects.toThrow();
});

it('does not interpret rejected cancellation as rejection of the order', async () => {
  const ctx = context(account, { Data: [{ ...activity, Status: 'Cancelled', SubStatus: 'Rejected' }] });
  expect(await driver.status({ ...ctx, mode: 'live' }, ref)).toEqual({ status: 'unknown', filledQty: 1, avgPrice: 9 });
  expect(ctx.fetch.mock.calls[0]?.[0]).toBe('https://gateway.saxobank.com/openapi/port/v1/accounts/XYZ%3D%3D');
});

it('refuses missing or wrong client references on a cancel', async () => {
  for (const ExternalReference of [undefined, 'other']) {
    const ctx = context(account, { Data: [{ ...activity, ExternalReference }] });
    await expect(driver.cancel(ctx, ref)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  }
});

it('distinguishes a broker rejection from an ambiguous technical error', async () => {
  await expect(
    driver.place(context(account, stock, { ErrorInfo: { ErrorCode: 'OrderRejectedByBroker' } }), ticket),
  ).rejects.toMatchObject({ code: 'rejected' });
  await expect(
    driver.place(context(account, stock, { ErrorInfo: { ErrorCode: 'CouldNotCompleteRequest' } }), ticket),
  ).rejects.not.toMatchObject({ code: 'rejected' });
});

it('pages account orders without following supplied URLs and verifies order currency', async () => {
  const row = {
    ...account,
    ...stock,
    OrderId: '456',
    OrderAmountType: 'Quantity',
    OpenOrderType: 'Limit',
    DisplayAndFormat: { Currency: 'USD' },
    BuySell: 'Sell',
    Amount: 2,
    Price: 8,
    FilledAmount: 1,
  };
  const ctx = context(
    account,
    { __count: 2, __next: 'https://elsewhere.invalid', Data: [row] },
    { __count: 2, Data: [{ ...row, OrderId: '457' }] },
  );
  expect(await driver.openOrders!(ctx)).toMatchObject([
    { venueOrderId: '456', ticker: '123', qty: 2, price: 8, filledQty: 1, side: 'sell' },
    { venueOrderId: '457' },
  ]);
  const url = new URL(ctx.fetch.mock.calls[2]![0]);
  expect(url.host).toBe('gateway.saxobank.com');
  expect(url.searchParams.get('$skip')).toBe('1');
  for (const response of [
    { Data: [], __count: 2 },
    { Data: [{ ...row, AccountKey: 'other' }] },
    { Data: [{ ...row, DisplayAndFormat: { Currency: 'EUR' } }] },
  ])
    await expect(driver.openOrders!(context(account, response))).rejects.toThrow();
  const gtc = context(account, stock, { OrderId: '456' });
  await driver.place(gtc, { ...ticket, timeInForce: 'GTC' });
  expect(JSON.parse(gtc.fetch.mock.calls[2]![1]!.body!).OrderDuration.DurationType).toBe('GoodTillCancel');
});
