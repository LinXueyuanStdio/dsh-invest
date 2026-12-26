import { it, expect } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';
function fixture(...queue: unknown[]) {
  const calls: { url: string; body?: string; method?: string }[] = [];
  const ctx: BrokerContext = {
    mode: 'testnet',
    now: Date.now,
    credentials: { token: 'test' },
    async fetch(url, init) {
      calls.push({ url, body: init?.body, method: init?.method });
      const response = queue.shift();
      return { status: 200, text: async () => JSON.stringify(response) };
    },
  };
  return { ctx, calls };
}
const ref = { clientOrderId: 'local', venueOrderId: 'abc' };
const receipt = { Result: 0, OrderId: 'abc' };
const row = {
  ID: 'abc',
  CashMargin: 1,
  AccountType: 4,
  OrderQty: 300,
  CumQty: 100,
  State: 3,
  Details: [{ RecType: 8, Qty: 100, Price: 22 }],
};
it('uses broker-only cash, locked qty and verification port', async () => {
  const { ctx, calls } = fixture(
    { AuKCStockAccountWallet: 50, StockAccountWallet: 500 },
    [{ AccountType: 4, Symbol: '7203', Price: 5, CurrentPrice: 6, LeavesQty: 300, HoldQty: 100 }],
    receipt,
  );
  expect(await driver.snapshot(ctx)).toMatchObject({ cash: 50, positions: [{ availableQty: 200, markPrice: 6 }] });
  expect(await driver.place(ctx, { ticker: '7203', side: 'sell', qty: 100, price: 22, clientOrderId: 'local' })).toBe(
    'abc',
  );
  expect(calls.every((c) => c.url.startsWith('http://127.0.0.1:18081/kabusapi/'))).toBe(true);
  expect(JSON.parse(calls[2]!.body!)).toMatchObject({
    FrontOrderType: 20,
    Side: '1',
    FundType: '  ',
    AccountType: 4,
  });
});
it('checks partial execution details and distinguishes completed from canceled', async () => {
  const { ctx, calls } = fixture([row], receipt, [{ ...row, State: 5, Details: [...row.Details, { RecType: 6 }] }]);
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(calls[1]?.method).toBe('PUT');
  await expect(driver.status(fixture([{ ...row, CumQty: 90 }]).ctx, ref)).rejects.toThrow();
  await expect(driver.status(fixture([{ ...row, AccountType: 2 }]).ctx, ref)).rejects.toThrow();
});
it('keeps partial fills during modification and only cancels a working order', async () => {
  const pending = { ...row, State: 4 };
  const { ctx, calls } = fixture(
    [pending],
    [pending],
    [{ ...row, State: 5, Details: [...row.Details, { RecType: 6 }] }],
  );
  await expect(driver.status(ctx, ref)).resolves.toEqual({ status: 'open', filledQty: 100, avgPrice: 22 });
  await expect(driver.cancel(ctx, ref)).resolves.toBe(false);
  await expect(driver.cancel(ctx, ref)).resolves.toBe(true);
  expect(calls.every((c) => c.method === 'GET')).toBe(true);
});
it('does not cancel if reported fills exceed the order or include an invalid trade', async () => {
  for (const bad of [
    { ...row, OrderQty: 50 },
    { ...row, Details: [{ RecType: 8, Qty: 100, Price: -1 }] },
  ]) {
    const { ctx, calls } = fixture([bad]);
    await expect(driver.cancel(ctx, ref)).rejects.toThrow();
    expect(calls).toHaveLength(1);
  }
});

it('sends IOC limit and lists only active specific-account cash orders with detail totals', async () => {
  const order = { ...row, Symbol: '7203', Side: '1', Price: 22 };
  const { ctx, calls } = fixture(receipt, [{ ...order, State: 5 }, order]);
  const venueOrderId = await driver.place(ctx, {
    ticker: '7203',
    side: 'sell',
    qty: 300,
    price: 22,
    clientOrderId: 'a',
    timeInForce: 'IOC',
  });
  expect(JSON.parse(calls[0]!.body!).FrontOrderType).toBe(27);
  expect(await driver.openOrders!(ctx)).toEqual([
    {
      venueOrderId,
      ticker: '7203',
      side: 'sell',
      qty: 300,
      price: 22,
      type: 'limit',
      filledQty: 100,
      filledNotional: 2200,
    },
  ]);
  expect(calls[1]!.url).toContain('/orders?product=1&details=true');
  for (const bad of [{ State: 6 }, { Details: [] }, { CashMargin: 2 }, { AccountType: 1 }])
    await expect(driver.openOrders!(fixture([{ ...order, ...bad }]).ctx)).rejects.toThrow();
});
