import { createHmac } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { localBroker, mainlandTicker } from '../src/cn/index.ts';
import type { BrokerContext, Ticket } from '../src/driver.ts';

const driver = localBroker({
  id: 'test', label: 'Test', currency: 'CNY', modes: ['live'], ticker: mainlandTicker, lotSize: 100, priceStep: 0.01,
});
const credentials = { port: '17721', secret: 'a'.repeat(64), account: '000012', instance: 'desk' };
const ticket: Ticket = { ticker: '600000.SH', price: 10.1, qty: 100, side: 'buy', clientOrderId: 'issue' };
const ref = { venueOrderId: '18446744073709551611', clientOrderId: ticket.clientOrderId };
const sign = (body: string) => createHmac('sha256', Buffer.from(credentials.secret, 'hex')).update(body).digest('hex');
function context(...results: unknown[]): BrokerContext {
  return { credentials, mode: 'live', now: () => 1000,
    fetch: vi.fn<BrokerContext['fetch']>(async (url, init) => {
      expect(url).toBe('http://127.0.0.1:17721/broker');
      expect(init?.method).toBe('POST');
      const body = init!.body!;
      expect(init!.headers!['X-Broker-Signature']).toBe(sign(body));
      const data = JSON.parse(body);
      expect(data).toMatchObject({ provider: 'test', mode: 'live', account: '000012', instance: 'desk', at: 1000 });
      expect(body).not.toContain(credentials.secret);
      const payload = JSON.stringify(results.shift());
      return { status: 200, text: async () => JSON.stringify({ payload, signature: sign(data.nonce + '.' + payload) }) };
    }),
  };
}

it('binds signed responses to the request, keeps IDs lossless and reports cancel-pending', async () => {
  const cash = { cash: 220, availableCash: 200, positions: [], readOnly: false };
  const partial = { status: 'open', filledQty: 70, avgPrice: 10 };
  const ctx = context(cash, ref.venueOrderId, partial, false);
  expect(await driver.snapshot(ctx)).toEqual(cash);
  expect(await driver.place(ctx, ticket)).toBe(ref.venueOrderId);
  expect(await driver.status(ctx, ref)).toEqual(partial);
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(vi.mocked(ctx.fetch).mock.calls.map(([, init]) => JSON.parse(init!.body!).operation))
    .toEqual(['snapshot', 'place', 'status', 'cancel']);
});

it('rejects misconfigured loopback, invalid lots and prices before transport', async () => {
  const ctx = context();
  for (const port of ['80', '8080@example.org', '65536', '1e4']) {
    await expect(driver.snapshot({ ...ctx, credentials: { ...credentials, port } })).rejects.toThrow();
  }
  await expect(driver.snapshot({ ...ctx, mode: 'testnet' })).rejects.toThrow();
  await expect(driver.place(ctx, { ...ticket, qty: 101 })).rejects.toThrow();
  await expect(driver.place(ctx, { ...ticket, price: 0.001 })).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
});

it('fails closed on bad response signatures, SDK failures or malformed output without resubmission', async () => {
  const ctx = context({ cash: 25 }, 123, { status: 'filled', filledQty: 100 }, 'ok');
  await expect(driver.snapshot(ctx)).rejects.toThrow();
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  await expect(driver.status(ctx, ref)).rejects.toThrow();
  await expect(driver.cancel(ctx, ref)).rejects.toThrow();
  vi.mocked(ctx.fetch).mockResolvedValueOnce({ status: 200, text: async () => '{"payload":"123","signature":"01"}' });
  await expect(driver.place(ctx, ticket)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(5);
});

it('opts in to signed open orders without fabricating a local ID or hiding partial responses', async () => {
  const enabled = localBroker({ id: 'test', label: 'Test', currency: 'CNY', modes: ['live'],
    ticker: mainlandTicker, supportsOpenOrders: true });
  const order = { venueOrderId: ref.venueOrderId, ticker: '600000.SH', side: 'buy', type: 'limit',
    qty: 100, price: 12, filledQty: 10, filledNotional: 118 };
  expect(driver.openOrders).toBeUndefined();
  const ctx = context([order], [], { positions: [{ ticker: '600000.SH', qty: 100, avgPrice: 7, markPrice: 10 }],
    frozenCash: 5, cash: 10, readOnly: true });
  expect(await enabled.openOrders!(ctx)).toEqual([order]);
  expect(JSON.parse(vi.mocked(ctx.fetch).mock.calls[0]![1]!.body!).operation).toBe('openOrders');
  expect(await enabled.openOrders!(ctx)).toEqual([]);
  expect(await enabled.snapshot(ctx)).toMatchObject({ frozenCash: 5, positions: [{ markPrice: 10 }] });
  for (const malformed of [null, [order, order], [{ ...order, filledQty: 100 }],
    [{ ...order, clientOrderId: 'remark' }], [{ ...order, ticker: '000001.SH' }]]) {
    await expect(enabled.openOrders!(context(malformed))).rejects.toThrow();
  }
});

it('restricts signed same-order repricing to opted-in gateways with a matching ticket', async () => {
  expect(driver.modifyPrice).toBeUndefined();
  const enabled = localBroker({ id: 'test', label: 'Test', currency: 'CNY', modes: ['live'],
    ticker: mainlandTicker, supportsModifyPrice: true, priceStep: 0.01 });
  const partial = { status: 'open', filledQty: 20, avgPrice: 10 };
  const ctx = context(partial, { status: 'unknown', filledQty: 0 });
  await expect(enabled.modifyPrice!(ctx, ref, ticket, ticket.price)).rejects.toThrow();
  await expect(enabled.modifyPrice!(ctx, ref, ticket, 12.001)).rejects.toThrow();
  await expect(enabled.modifyPrice!(ctx, { ...ref, clientOrderId: 'other' }, ticket, 12)).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
  expect(await enabled.modifyPrice!(ctx, ref, ticket, 12)).toEqual(partial);
  expect(JSON.parse(vi.mocked(ctx.fetch).mock.calls[0]![1]!.body!)).toMatchObject({
    operation: 'modifyPrice', args: { ...ref, ...ticket, newPrice: 12 },
  });
  await expect(enabled.modifyPrice!(ctx, ref, ticket, 13)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(2);
});
