import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const auth = { authenticated: true, competing: false, connected: true };
const accounts = {
  accounts: ['DU1'],
  selectedAccount: 'DU1',
  isPaper: true,
  acctProps: { DU1: { hasChildAccounts: false, allowCustomerTime: false } },
};
const portfolio = {
  accountId: 'DU1',
  currency: 'USD',
  tradingType: 'CASH',
  clearingStatus: 'O',
  brokerageAccess: true,
  noClientTrading: false,
};
const ledger = {
  USD: { acctcode: 'DU1', currency: 'USD', cashbalance: 20, settledcash: 15, stockmarketvalue: 18 },
  BASE: { acctcode: 'DU1', currency: 'BASE', netliquidationvalue: 38 },
};
const contract = { con_id: 265598, currency: 'USD', instrument_type: 'STK', smart_available: true };
const ref = { venueOrderId: '170', clientOrderId: 't' };
const ticket = { ticker: '265598', qty: 2, price: 10, side: 'sell' as const, clientOrderId: 't' };
const order = {
  order_id: 170,
  account: 'DU1',
  sec_type: 'STK',
  currency: 'USD',
  tif: 'DAY',
  order_type: 'LIMIT',
  order_status: 'Submitted',
  cum_fill: '1',
  average_price: '10.5',
};

function context(...data: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify(data.shift()),
  }));
  return { mode: 'testnet' as const, credentials: { accountId: 'DU1' }, now: Date.now, fetch };
}
it('reads an authenticated local cash ledger and uncached positions', async () => {
  const ctx = context(auth, accounts, [portfolio], ledger, [
    { secType: 'STK', currency: 'USD', position: 2, conid: '265598', avgPrice: 9, marketPrice: 10 },
  ]);
  expect(await driver.snapshot(ctx)).toEqual({
    cash: 20,
    availableCash: 15,
    equity: 38,
    positions: [{ ticker: '265598', qty: 2, avgPrice: 9, markPrice: 10 }],
  });
  expect(ctx.fetch.mock.calls.every(([url]) => url.startsWith('https://localhost:5000/v1/api/'))).toBe(true);
  await expect(driver.snapshot(context(auth, accounts, [portfolio], ledger, []))).rejects.toThrow();
  await expect(driver.snapshot(context(auth, accounts, [{ ...portfolio, tradingType: 'PMRGN' }]))).rejects.toThrow();
});
it('refuses competing sessions, wrong environment, other account or non-stock contract', async () => {
  for (const ctx of [
    context({ ...auth, competing: true }),
    context(auth, { ...accounts, isPaper: false }),
    context(auth, { ...accounts, selectedAccount: 'OTHER' }),
    context(auth, accounts, { ...contract, instrument_type: 'OPT' }),
  ]) {
    await expect(driver.place(ctx, ticket)).rejects.toThrow();
    expect(ctx.fetch.mock.calls.some(([url]) => url.endsWith('/orders'))).toBe(false);
  }
});
it('submits one SMART day limit order without confirming warnings', async () => {
  const ctx = context(auth, accounts, contract, [{ order_id: '170', order_status: 'Submitted' }]);
  expect(await driver.place(ctx, ticket)).toBe('170');
  expect(JSON.parse(ctx.fetch.mock.calls[3]?.[1]?.body ?? '')).toMatchObject({
    orders: [{ acctId: 'DU1', conid: 265598, side: 'SELL', orderType: 'LMT', tif: 'DAY', price: 10, quantity: 2 }],
  });
  const pending = context(auth, accounts, contract, [{ id: 'warn', message: ['review'] }]);
  await expect(driver.place(pending, ticket)).rejects.toThrow();
  expect(pending.fetch).toHaveBeenCalledTimes(4);
});
it('blocks mass cancel and reconciles a partial execution', async () => {
  const bad = context(auth, accounts);
  await expect(driver.cancel(bad, { ...ref, venueOrderId: '-1' })).rejects.toThrow();
  expect(bad.fetch).toHaveBeenCalledTimes(2);
  const ctx = context(
    auth,
    accounts,
    order,
    {
      snapshot: true,
      orders: [{ orderId: 170, account: 'DU1', status: 'Submitted', order_ref: 'e3b98a4da31a127d4bde6e43033f66ba' }],
    },
    { order_id: 170, account: 'DU1' },
    { ...order, order_status: 'PendingCancel' },
    auth,
    accounts,
    { ...order, order_status: 'Cancelled' },
  );
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls[4]?.[1]?.method).toBe('DELETE');
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 1, avgPrice: 10.5 });
});

it('requires matching account and order reference and never resends a pending cancellation', async () => {
  const foreign = context(auth, accounts, { ...order, account: 'DU2' });
  await expect(driver.cancel(foreign, ref)).rejects.toThrow();
  expect(foreign.fetch).toHaveBeenCalledTimes(3);
  for (const status of ['PreCancelled', 'PendingCancel']) {
    const ctx = context(auth, accounts, { ...order, order_status: status });
    expect(await driver.cancel(ctx, ref)).toBe(false);
    expect(ctx.fetch).toHaveBeenCalledTimes(3);
  }
  const other = context(auth, accounts, order, {
    snapshot: true,
    orders: [{ orderId: 170, account: 'DU1', status: 'Submitted', order_ref: 'other' }],
  });
  expect(await driver.cancel(other, ref)).toBe(false);
  expect(other.fetch).toHaveBeenCalledTimes(4);
});

it('classifies a lost session as unauthorized and leaves pending orders open', async () => {
  await expect(driver.status(context({ ...auth, authenticated: false }), ref)).rejects.toMatchObject({
    code: 'unauthorized',
  });
  expect(await driver.status(context(auth, accounts, { ...order, order_status: 'PreCancelled' }), ref)).toEqual({
    status: 'open',
    filledQty: 1,
    avgPrice: 10.5,
  });
});

it('keeps only working orders from complete account snapshots and passes GTC', async () => {
  const row = {
    acct: 'DU1',
    conid: 265598,
    orderId: 170,
    status: 'Submitted',
    cashCcy: 'USD',
    secType: 'STK',
    orderType: 'Limit',
    side: 'SELL',
    filledQuantity: 1,
    remainingQuantity: 1,
    price: 10,
    avgPrice: '10.5',
  };
  expect(
    await driver.openOrders!(
      context(auth, accounts, { snapshot: true, orders: [row, { ...row, orderId: 171, status: 'Filled' }] }),
    ),
  ).toEqual([
    { venueOrderId: '170', ticker: '265598', side: 'sell', qty: 2, price: 10, filledQty: 1, filledNotional: 10.5 },
  ]);
  for (const batch of [
    { snapshot: false, orders: [] },
    { snapshot: true, orders: [{ ...row, acct: 'other' }] },
    { snapshot: true, orders: Array(1000).fill(row) },
    { snapshot: true, orders: [{ ...row, price: undefined }] },
  ])
    await expect(driver.openOrders!(context(auth, accounts, batch))).rejects.toThrow();
  const ctx = context(auth, accounts, contract, [{ order_id: '170', order_status: 'Submitted' }]);
  await driver.place(ctx, { ...ticket, timeInForce: 'GTC' });
  expect(JSON.parse(ctx.fetch.mock.calls[3]![1]!.body!).orders[0].tif).toBe('GTC');
});

it('modifies an unfilled order by its original ID and checks the echoed GTC limit', async () => {
  const row = {
    acct: 'DU1',
    conid: 265598,
    orderId: 170,
    order_ref: 'e3b98a4da31a127d4bde6e43033f66ba',
    status: 'Submitted',
    cashCcy: 'USD',
    secType: 'STK',
    orderType: 'Limit',
    side: 'SELL',
    filledQuantity: 0,
    remainingQuantity: 2,
    price: 10,
    timeInForce: 'GTC',
  };
  const before = { snapshot: true, orders: [row] };
  const receipt = [{ order_id: '170', order_status: 'Submitted' }];
  const ctx = context(auth, accounts, before, receipt, { snapshot: true, orders: [{ ...row, price: 11 }] });
  expect(await driver.modifyPrice!(ctx, ref, ticket, 11)).toMatchObject({ status: 'open', filledQty: 0 });
  const [url, init] = ctx.fetch.mock.calls[3]!;
  expect(url).toBe('https://localhost:5000/v1/api/iserver/account/DU1/order/170');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(init!.body!)).toEqual({
    acctId: 'DU1',
    conid: 265598,
    conidex: '265598@SMART',
    side: 'SELL',
    orderType: 'LMT',
    tif: 'GTC',
    quantity: 2,
    price: 11,
    outsideRTH: false,
    cOID: row.order_ref,
  });
  for (const change of [
    { acct: 'other' },
    { order_ref: 'other' },
    { price: 9 },
    { side: 'BUY' },
    { conid: 22 },
    { remainingQuantity: 1, filledQuantity: 1, avgPrice: '10' },
    { status: 'PendingCancel' },
  ]) {
    const bad = context(auth, accounts, { snapshot: true, orders: [{ ...row, ...change }] });
    await expect(driver.modifyPrice!(bad, ref, ticket, 11)).rejects.toThrow();
    expect(bad.fetch).toHaveBeenCalledTimes(3);
  }
  for (const bad of [
    context(auth, accounts, before, [{ id: 'warning', message: ['confirm'] }]),
    context(auth, accounts, before, [{ order_id: '171', order_status: 'Submitted' }]),
    context(auth, accounts, before, receipt, before),
    context(auth, accounts, before, receipt, { snapshot: true, orders: [{ ...row, price: 11, timeInForce: 'DAY' }] }),
    context(auth, accounts, before, receipt, { snapshot: true, orders: [{ ...row, price: 11, acct: 'DU2' }] }),
  ]) {
    await expect(driver.modifyPrice!(bad, ref, ticket, 11)).rejects.toThrow();
    expect(bad.fetch.mock.calls.filter(([path]) => path.endsWith('/order/170'))).toHaveLength(1);
  }
});
