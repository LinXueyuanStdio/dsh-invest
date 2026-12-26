import { generateKeyPairSync, verify } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = String(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
const account = '20191221901212121';
const ticket = { ticker: 'AAPL', side: 'buy' as const, price: 20, qty: 3, clientOrderId: 'c' };
const ref = { venueOrderId: '1234567890123456789', clientOrderId: 'c' };
const stock = { account, symbol: 'AAPL', currency: 'USD', market: 'US', secType: 'STK' };
const open = { ...stock, id: ref.venueOrderId, totalQuantity: 3, filledQuantity: 1, avgFillPrice: 20, status: 5 };
function fixture(...data: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ code: 0, data: data.shift() }),
  }));
  return {
    mode: 'testnet' as const,
    credentials: { accountId: account, privateKey, tigerId: '123' },
    fetch,
    now: () => 0,
  };
}

it('uses the USD securities bucket and the correct position scale', async () => {
  const assets = {
    accountId: account,
    segments: [
      {
        category: 'S',
        currency: 'USD',
        netLiquidation: '284.5',
        currencyAssets: [{ currency: 'USD', cashBalance: '232', cashAvailableForTrade: 200 }],
      },
    ],
  };
  const ctx = fixture(assets, {
    items: [{ ...stock, position: 25, positionScale: 1, salableQty: 2, averageCost: 20, latestPrice: 21 }],
  });
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('AAPL');
  expect(snapshot).toMatchObject({
    cash: 232,
    equity: 284.5,
    availableCash: 200,
    positions: [{ ticker: 'AAPL', qty: 2.5, availableQty: 2, avgPrice: 20, markPrice: 21 }],
  });
  await expect(driver.snapshot(fixture(assets, { items: [], total: 1 }))).rejects.toThrow();
  await expect(driver.snapshot(fixture({ ...assets, accountId: 'other' }))).rejects.toThrow();
});
it('signs the exact wire payload and preserves large numeric IDs across double encoding', async () => {
  const ctx = fixture('{"id":1234567890123456789}', { items: [open] }, open, { id: ref.venueOrderId }, [
    { ...open, status: 'Cancelled' },
  ]);
  expect(await driver.place(ctx, ticket)).toBe(ref.venueOrderId);
  const [url, options] = ctx.fetch.mock.calls[0]!;
  expect(url).toBe('https://openapi.tigerfintech.com/gateway');
  const { sign, ...params } = JSON.parse(options!.body!);
  const canonical = Object.keys(params)
    .sort()
    .map((k) => k + '=' + params[k])
    .join('&');
  expect(verify('RSA-SHA1', Buffer.from(canonical), keys.publicKey, Buffer.from(sign, 'base64'))).toBe(true);
  expect(JSON.parse(params.biz_content)).toMatchObject({
    account,
    action: 'BUY',
    symbol: 'AAPL',
    order_type: 'LMT',
    limit_price: 20,
    time_in_force: 'DAY',
    outside_rth: false,
  });
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 20 });
  expect(await driver.cancel(ctx, ref)).toBe(true);
});
it('prevents paper/live confusion and refuses unknown or ambiguous orders', async () => {
  const ctx = fixture({ ...open, status: 999 });
  await expect(driver.place({ ...ctx, mode: 'live' }, ticket)).rejects.toThrow();
  await expect(
    driver.place({ ...ctx, credentials: { ...ctx.credentials, accountId: '12345' } }, ticket),
  ).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
  await expect(driver.status(fixture([open, open]), ref)).rejects.toThrow();
  await expect(driver.status(fixture({ ...open, currency: 'HKD' }), ref)).rejects.toThrow();
});

it('never submits a second cancellation while reports still show a pending order', async () => {
  for (const state of [
    { status: 3 },
    { status: 'PendingCancel' },
    { canCancel: false },
    { cancelStatus: 'RECEIVED' },
  ]) {
    const row = { ...open, ...state };
    const ctx = fixture(row, row);
    expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 20 });
    expect(await driver.cancel(ctx, ref)).toBe(false);
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  }
});
it('rejects precision loss on scaled integer quantities', async () => {
  const report = { ...open, filledQuantity: '9007199254740993', filledQuantityScale: 10, totalQuantity: 1_000_000 };
  await expect(driver.status(fixture(report), ref)).rejects.toThrow();
});

it('matches an active GTC order by global ID and refuses uncertain active lists', async () => {
  const row = { ...open, orderType: 'LMT', action: 'BUY', limitPrice: 20, filledQuantity: 10, filledQuantityScale: 1 };
  const ctx = fixture({ id: row.id }, { items: [row] });
  const venueOrderId = await driver.place(ctx, { ...ticket, timeInForce: 'GTC' });
  expect(JSON.parse(JSON.parse(ctx.fetch.mock.calls[0]![1]!.body!).biz_content)).toMatchObject({
    time_in_force: 'GTC',
  });
  expect(await driver.openOrders!(ctx)).toEqual([
    { venueOrderId, ticker: 'AAPL', side: 'buy', type: 'limit', qty: 3, price: 20, filledQty: 1, filledNotional: 20 },
  ]);
  expect(JSON.parse(ctx.fetch.mock.calls[1]![1]!.body!).method).toBe('active_orders');
  for (const result of [
    { items: [row], nextPageToken: 'more' },
    [{ ...row, status: 999 }],
    [{ ...row, account: '123' }],
    Array(100).fill(row),
  ]) {
    await expect(driver.openOrders!(fixture(result))).rejects.toThrow();
  }
});

it('keeps GTC terms and requires explicit replacement confirmation on the same order', async () => {
  const row = {
    ...open,
    action: 'BUY',
    orderType: 'LMT',
    limitPrice: 20,
    timeInForce: 'GTC',
    outsideRth: false,
    canModify: true,
  };
  const after = { ...row, limitPrice: 21, replaceStatus: 'REPLACED' };
  const ctx = fixture(row, open, after);
  expect((await driver.modifyPrice!(ctx, ref, ticket, 21)).filledQty).toBe(1);
  const call = JSON.parse(ctx.fetch.mock.calls[1]![1]!.body!);
  expect(call.method).toBe('modify_order');
  expect(JSON.parse(call.biz_content)).toMatchObject({
    id: row.id,
    time_in_force: 'GTC',
    total_quantity: 3,
    limit_price: 21,
  });
  for (const bad of [{ limitPrice: 20 }, { replaceStatus: 'RECEIVED' }, { id: '99' }, { timeInForce: 'DAY' }])
    await expect(driver.modifyPrice!(fixture(row, open, { ...after, ...bad }), ref, ticket, 21)).rejects.toThrow();
  const waiting = fixture({ ...row, replaceStatus: 'RECEIVED' });
  await expect(driver.modifyPrice!(waiting, ref, ticket, 21)).rejects.toThrow();
  expect(waiting.fetch).toHaveBeenCalledTimes(1);
});
