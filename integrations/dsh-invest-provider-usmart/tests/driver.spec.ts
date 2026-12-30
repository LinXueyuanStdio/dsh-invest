import { generateKeyPairSync, verify } from 'node:crypto';
import type { BrokerContext } from 'dsh-invest-broker';
import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = String(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
const uuid = '1234567890123456789';
const token = 'header.' + Buffer.from('{"uuid":' + uuid + '}').toString('base64url') + '.sig';
const ticket = { ticker: 'IBM', clientOrderId: 'a', price: 45, qty: 2, side: 'sell' as const };
function fixture(...rows: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ code: 0, data: rows.shift() }),
  }));
  return {
    mode: 'live' as const,
    credentials: { uuid, token, privateKey, channel: '123' },
    now: Date.now,
    fetch,
    rows,
  };
}

it('verifies the session owner and cash account type', async () => {
  const ctx = fixture(
    { assetProp: '0' },
    {
      asset: 100,
      enableBalance: '20',
      frozenBalance: '2',
      stockHoldingList: [
        {
          exchangeType: 5,
          stockCode: 'IBM',
          currentAmount: '2',
          lastPrice: '43',
          enableAmount: '1',
          costPriceAccurate: '40',
        },
      ],
    },
  );
  await expect(driver.snapshot({ ...ctx, mode: 'testnet' })).rejects.toThrow();
  await expect(driver.snapshot({ ...ctx, credentials: { ...ctx.credentials, uuid: '42' } })).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
  const snapshot = await driver.snapshot(ctx);
  for (const [, init] of ctx.fetch.mock.calls) {
    expect(init!.headers!['X-Request-Id']).toMatch(/^[1-8]\d{18}$/);
  }
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('IBM');
  expect(snapshot).toMatchObject({
    cash: 20,
    frozenCash: 2,
    equity: 100,
    positions: [{ ticker: 'IBM', qty: 2, avgPrice: 40, markPrice: 43, availableQty: 1 }],
  });
  await expect(driver.snapshot(fixture({ assetProp: 'M' }))).rejects.toThrow();
});
it('binds the signed submission to its serial number and reconciles a partial cancellation', async () => {
  const entrustId = '8123456789012345678';
  const ctx = fixture({ entrustId, status: 1 });
  const ref = { venueOrderId: await driver.place(ctx, ticket), clientOrderId: 'a' };
  const [url, options] = ctx.fetch.mock.calls[0]!;
  expect(url).toBe('https://open-jy.yxzq.com/order-center-sg/open-api/entrust-order');
  const serialNo = options!.headers!['X-Request-Id'];
  expect(serialNo).toBe('3943969204161838926');
  expect(
    verify('RSA-MD5', Buffer.from(options!.body!), keys.publicKey, Buffer.from(options!.headers!['X-Sign']!, 'base64')),
  ).toBe(true);
  expect(JSON.parse(options!.body!)).toMatchObject({
    serialNo,
    entrustProp: '0',
    entrustType: 1,
    sessionType: 0,
    exchangeType: 5,
    stockCode: 'IBM',
  });
  const open = {
    serialNo,
    entrustId,
    moneyType: 1,
    exchangeType: 5,
    flag: '0',
    status: 3,
    entrustAmount: 2,
    businessAmount: 1,
    businessAveragePrice: 45,
  };
  const page = { pageNum: 1, total: 1, list: [open] };
  ctx.rows.push(
    { pageNum: 1, total: 2, list: [{ entrustId: '9' }] },
    { pageNum: 2, total: 2, list: [open] },
    page,
    { entrustId, status: 4 },
    { ...page, list: [{ ...open, status: 7 }] },
  );
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 45 });
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(JSON.parse(ctx.fetch.mock.calls[4]![1]!.body!)).toEqual({
    actionType: 0,
    entrustAmount: 0,
    entrustPrice: 0,
    entrustId,
  });
  await expect(driver.cancel(fixture(page), { ...ref, clientOrderId: 'other' })).rejects.toThrow();
});
it('rejects truncated data and never repeats an unconfirmed order', async () => {
  const ctx = fixture({ status: 1 });
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
  await expect(
    driver.status(fixture({ pageNum: 1, total: 1, list: [] }), { venueOrderId: '9', clientOrderId: 'a' }),
  ).rejects.toThrow();
});

it('preserves partial fills without re-sending a pending cancellation', async () => {
  const entrustId = '123';
  const ctx = fixture({ status: 1, entrustId });
  const ref = { clientOrderId: ticket.clientOrderId, venueOrderId: await driver.place(ctx, ticket) };
  const serialNo = ctx.fetch.mock.calls[0]![1]!.headers!['X-Request-Id'];
  const row = {
    serialNo,
    entrustId,
    status: 4,
    moneyType: 1,
    exchangeType: 5,
    flag: '0',
    entrustAmount: 2,
    businessAmount: 1,
    businessAveragePrice: 45,
  };
  const page = { pageNum: 1, total: 1, list: [row] };
  ctx.rows.push(page, page);
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 45 });
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch).toHaveBeenCalledTimes(3);
});
it('classifies explicit broker rejection and invalid session credentials', async () => {
  await expect(driver.place(fixture({ status: 8 }), ticket)).rejects.toMatchObject({ code: 'rejected' });
  const ctx = fixture();
  await expect(driver.snapshot({ ...ctx, credentials: { ...ctx.credentials, uuid: '1' } })).rejects.toMatchObject({
    code: 'unauthorized',
  });
});

it('reads every page of US cash orders and never treats a serial hash as a client order ID', async () => {
  const row = {
    entrustId: '345',
    stockCode: 'IBM',
    exchangeType: 5,
    moneyType: 1,
    flag: '0',
    entrustType: 1,
    entrustProp: '0',
    status: 3,
    entrustPrice: 45,
    entrustAmount: 2,
    businessAmount: 1,
    businessAveragePrice: 46,
    serialNo: '1234',
  };
  const first = { pageNum: 1, total: 2, list: [row] };
  const second = { pageNum: 2, total: 2, list: [{ ...row, entrustId: '567', status: 7 }] };
  expect(await driver.openOrders!(fixture(first, second))).toEqual([
    {
      venueOrderId: '345',
      ticker: 'IBM',
      side: 'sell',
      qty: 2,
      price: 45,
      type: 'limit',
      filledQty: 1,
      filledNotional: 46,
    },
  ]);
  for (const bad of [
    { ...second, total: 1 },
    { ...second, list: [] },
    { ...second, list: [row] },
    { ...second, list: [{ ...row, entrustId: '777', status: 999 }] },
  ])
    await expect(driver.openOrders!(fixture(first, bad))).rejects.toThrow();
});

it('requires the original serial and a confirmed regular US limit after a price change', async () => {
  const ack = { entrustId: '357', status: 5 };
  const ctx = fixture({ ...ack, status: 2 });
  const ref = { clientOrderId: ticket.clientOrderId, venueOrderId: await driver.place(ctx, ticket) };
  const serialNo = ctx.fetch.mock.calls[0]![1]!.headers!['X-Request-Id'];
  const page = (price: number, status = 2) => ({
    pageNum: 1,
    total: 1,
    list: [
      {
        ...ack,
        serialNo,
        stockCode: 'IBM',
        entrustAmount: 2,
        businessAmount: 0,
        moneyType: 1,
        exchangeType: 5,
        flag: '0',
        entrustType: 1,
        entrustProp: '0',
        entrustPrice: price,
        status,
      },
    ],
  });
  ctx.rows.push(page(45), ack, page(46));
  expect((await driver.modifyPrice!(ctx, ref, ticket, 46)).status).toBe('open');
  expect(JSON.parse(ctx.fetch.mock.calls[2]![1]!.body!)).toMatchObject({
    actionType: 1,
    entrustId: '357',
    entrustPrice: 46,
    entrustAmount: 2,
  });
  for (const bad of [page(45), page(46, 5)])
    await expect(driver.modifyPrice!(fixture(page(45), ack, bad), ref, ticket, 46)).rejects.toThrow();
  const mismatch = fixture(page(45));
  await expect(driver.modifyPrice!(mismatch, { ...ref, clientOrderId: 'other' }, ticket, 46)).rejects.toThrow();
  expect(mismatch.fetch).toHaveBeenCalledTimes(1);
});
