import { createHmac } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

const id = { AccountID: 'P123', AccountType: 'U' };
const ref = { venueOrderId: '0123', clientOrderId: 'c' };
const open = {
  ...id,
  Currency: 'HKD',
  Exchange: 'HKG',
  OrderNo: '0123',
  Status: '601',
  CumQty: 1,
  OrderQty: 2,
  AvgFilledPrice: 21,
};
const ticket = { ticker: '00700', side: 'sell' as const, qty: 2, price: 21, clientOrderId: 'c' };
function fixture(...rows: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ code: 0, data: rows.shift() }),
  }));
  return {
    mode: 'live' as const,
    now: () => 123,
    credentials: { appId: 'app', secret: 'YWJj', accountId: 'P123' },
    fetch,
  };
}
it('signs sorted queries and maps HK balances', async () => {
  const ctx = fixture(
    { ...id, Currency: 'HKD', Ledger: '42', curAvail: 30, CashHold: '12', NetAV: 84 },
    {
      ...id,
      instrumentBalanceDetailVos: [{ ...open, Symbol: '00700', AllLedger: 2, MaxSellLedger: 1, AvgPx: 21, RTPx: 22 }],
    },
  );
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('00700');
  expect(snapshot).toEqual({
    cash: 42,
    availableCash: 30,
    frozenCash: 12,
    equity: 84,
    positions: [{ ticker: '00700', qty: 2, availableQty: 1, avgPrice: 21, markPrice: 22 }],
  });
  const [url, options] = ctx.fetch.mock.calls[0]!;
  const query = 'AccountID=P123&AccountType=U';
  expect(url).toBe('http://127.0.0.1:9001/api/v1/user/balance/summary?' + query);
  expect(options!.headers!.sign).toBe(
    createHmac('sha256', 'abc')
      .update('appid=app.nonce=' + options!.headers!.nonce + '.timestamp=123.' + query)
      .digest('base64url'),
  );
});
it('places LL DAY and preserves partial fills through cancellation', async () => {
  const ctx = fixture(open, open, open, { OrderNo: '0123' }, { ...open, Status: '402' });
  expect(await driver.place(ctx, ticket)).toBe('0123');
  expect(JSON.parse(ctx.fetch.mock.calls[0]![1]!.body!)).toMatchObject({
    ...id,
    Symbol: '00700',
    BuySell: 'S',
    OrderType: 'LL',
    TimeInForce: 'DAY',
  });
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 21 });
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(await driver.cancel(fixture(open, open, open), ref)).toBe(false);
});
it('blocks other accounts, markets and uncertain retries', async () => {
  const ctx = fixture({ ...open, AccountID: 'P321' });
  await expect(driver.cancel(ctx, ref)).rejects.toThrow();
  await expect(driver.place({ ...ctx, mode: 'testnet' }, ticket)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
  expect(() => driver.ticker('AAPL')).toThrow();
  const missing = fixture({});
  await expect(driver.place(missing, ticket)).rejects.toThrow();
  expect(missing.fetch).toHaveBeenCalledTimes(1);
  expect((await driver.status(fixture({ ...open, Status: '999' }), ref)).status).toBe('unknown');
});

it('keeps a partial order pending while a cancellation is in flight or forbidden', async () => {
  for (const row of [
    { ...open, Status: '611' },
    { ...open, CanCancel: 'N' },
  ]) {
    const ctx = fixture(row, row);
    expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 21 });
    expect(await driver.cancel(ctx, ref)).toBe(false);
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  }
});
it('signals a confirmed rejection separately from missing acknowledgement', async () => {
  await expect(driver.place(fixture({ Status: '401' }), ticket)).rejects.toMatchObject({ code: 'rejected' });
});

it('reads a single Chief order or list and rejects mismatched or unknown rows', async () => {
  const row = { ...open, AccountType: undefined, Symbol: '00700', Side: 'S', OrdType: 'LL', Price: '21' };
  const ctx = fixture(row, [row, { ...row, OrderNo: '234', Status: '402' }]);
  const expected = [
    {
      venueOrderId: '0123',
      ticker: '00700',
      side: 'sell',
      type: 'limit',
      qty: 2,
      price: 21,
      filledQty: 1,
      filledNotional: 21,
    },
  ];
  expect(await driver.openOrders!(ctx)).toEqual(expected);
  expect(await driver.openOrders!(ctx)).toEqual(expected);
  expect(JSON.parse(ctx.fetch.mock.calls[0]![1]!.body!)).toEqual({ ...id, Exchange: 'HKG' });
  for (const bad of [{ ...row, AccountID: 'P777' }, { ...row, Status: '999' }, {}])
    await expect(driver.openOrders!(fixture([row, bad]))).rejects.toThrow();
});

it('only updates a matching and amendable Chief order after rechecking the limit price', async () => {
  const row = {
    ...open,
    Status: '301',
    CumQty: 0,
    Symbol: '00700',
    Side: 'S',
    OrdType: 'LL',
    Price: 21,
    CanModify: 'Y',
    TimeInForce: 'DAY',
    TriggerCondition: '0',
  };
  const ctx = fixture(row, open, { ...row, Price: 22 });
  expect((await driver.modifyPrice!(ctx, ref, ticket, 22)).status).toBe('open');
  expect(JSON.parse(ctx.fetch.mock.calls[1]![1]!.body!)).toEqual({ OrderNo: '0123', Channel: 'K', Qty: 2, Price: 22 });
  for (const ack of [{ OrderNo: '321' }, open])
    await expect(driver.modifyPrice!(fixture(row, ack, row), ref, ticket, 22)).rejects.toThrow();
  const changed = fixture({ ...row, AccountID: 'P321' });
  await expect(driver.modifyPrice!(changed, ref, ticket, 22)).rejects.toThrow();
  expect(changed.fetch).toHaveBeenCalledTimes(1);
});
