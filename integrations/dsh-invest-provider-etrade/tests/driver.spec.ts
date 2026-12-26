import { createHmac } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';
import type { BrokerContext } from 'dsh-invest-broker';

const account = {
  accountId: '123',
  accountIdKey: 'AB_cd',
  accountMode: 'CASH',
  accountStatus: 'ACTIVE',
  institutionType: 'BROKERAGE',
};
const accounts = { AccountListResponse: { Accounts: { Account: [account] } } };
const balance = { BalanceResponse: { ...account, Computed: { cashBalance: 14, cashAvailableForInvestment: 12 } } };
const ticket = { ticker: 'IBM', qty: 2, price: 120, clientOrderId: 'sample-ticket', side: 'buy' as const };
const ref = { venueOrderId: '981', clientOrderId: ticket.clientOrderId };
const product = { securityType: 'EQ', symbol: 'IBM' };
const instrument = { Product: product, orderAction: 'BUY', quantity: 2, filledQuantity: 1, averageExecutionPrice: 119 };
const detail = {
  priceType: 'LIMIT',
  orderTerm: 'GOOD_FOR_DAY',
  marketSession: 'REGULAR',
  limitPrice: 120,
  Instrument: [instrument],
};
const preview = { accountId: '123', orderType: 'EQ', Order: [detail], PreviewIds: [{ previewId: 44 }] };
const orders = (status: string) => ({
  OrdersResponse: { Order: [{ orderType: 'EQ', orderId: 981, OrderDetail: [{ ...detail, status }] }] },
});
function context(...data: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => {
    const result = data.shift();
    return { status: result === 204 ? 204 : 200, text: async () => JSON.stringify(result) };
  });
  return {
    mode: 'testnet' as const,
    credentials: {
      accountId: '123',
      consumerKey: 'app',
      consumerSecret: 'a+b',
      accessToken: 'example',
      tokenSecret: 'c&d',
    },
    now: () => 1_700_000_000_000,
    fetch,
  };
}

it('signs the exact balance URL with OAuth 1 and parses equity holdings', async () => {
  const row = {
    accountId: '123',
    Position: [{ Product: product, quantity: 3, pricePaid: 110, marketValue: 360, positionType: 'LONG' }],
  };
  const ctx = context(accounts, balance, { PortfolioResponse: { AccountPortfolio: [row] } });
  expect(await driver.snapshot(ctx)).toMatchObject({
    cash: 14,
    availableCash: 12,
    positions: [{ ticker: 'IBM', qty: 3, avgPrice: 110, markPrice: 120 }],
  });
  const [url, init] = ctx.fetch.mock.calls[1]!;
  expect(url).toBe('https://apisb.etrade.com/v1/accounts/AB_cd/balance.json?instType=BROKERAGE&realTimeNAV=true');
  const header = init?.headers?.Authorization ?? '';
  const nonce = /oauth_nonce="(\w+)"/.exec(header)?.[1];
  const normalized =
    'instType=BROKERAGE&oauth_consumer_key=app&oauth_nonce=' +
    nonce +
    '&oauth_signature_method=HMAC-SHA1&oauth_timestamp=1700000000&oauth_token=example&oauth_version=1.0&realTimeNAV=true';
  const base = 'GET&' + encodeURIComponent(url.split('?')[0]!) + '&' + encodeURIComponent(normalized);
  const expected = createHmac('sha1', 'a%2Bb&c%26d').update(base).digest('base64');
  expect(header).toContain('oauth_signature="' + encodeURIComponent(expected) + '"');
  expect((await driver.snapshot(context(accounts, balance, 204))).positions).toEqual([]);
  await expect(
    driver.snapshot(
      context(accounts, balance, {
        PortfolioResponse: { AccountPortfolio: [{ ...row, nextPageNo: '2' }] },
      }),
    ),
  ).rejects.toThrow();
});
it('matches the preview, submits exactly once and reuses its client ID', async () => {
  const ctx = context(
    accounts,
    { PreviewOrderResponse: preview },
    { PlaceOrderResponse: { accountId: '123', orderType: 'EQ', OrderIds: [{ orderId: 981 }] } },
  );
  expect(await driver.place(ctx, ticket)).toBe('981');
  const request = JSON.parse(ctx.fetch.mock.calls[1]?.[1]?.body ?? '').PreviewOrderRequest;
  expect(request.clientOrderId).toMatch(/^[0-9a-f]{20}$/);
  expect(JSON.parse(ctx.fetch.mock.calls[2]?.[1]?.body ?? '').PlaceOrderRequest).toEqual({
    ...request,
    PreviewIds: [{ previewId: '44' }],
  });
  for (const wrong of [
    { ...preview, accountId: 'other' },
    { ...preview, Order: [{ ...detail, limitPrice: 111 }] },
    { ...preview, Messages: {} },
  ]) {
    const bad = context(accounts, { PreviewOrderResponse: wrong });
    await expect(driver.place(bad, ticket)).rejects.toThrow();
    expect(bad.fetch).toHaveBeenCalledTimes(2);
  }
});
it('follows only markers, preserves partial fills and confirms cancel', async () => {
  const ctx = context(
    accounts,
    { OrdersResponse: { Order: [], marker: 'next+page' } },
    orders('OPEN'),
    { CancelOrderResponse: { accountId: '123', orderId: 981 } },
    orders('CANCEL_REQUESTED'),
    accounts,
    orders('CANCELLED'),
  );
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls[2]?.[0]).toContain('marker=next%2Bpage');
  expect(ctx.fetch.mock.calls[3]?.[1]).toMatchObject({ method: 'PUT', body: '{"CancelOrderRequest":{"orderId":981}}' });
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 1, avgPrice: 119 });
});

it('does not submit after a failed live account check', async () => {
  const ctx = context({ AccountListResponse: { Accounts: { Account: [{ ...account, accountMode: 'MARGIN' }] } } });
  await expect(driver.place({ ...ctx, mode: 'live' }, ticket)).rejects.toThrow();
  expect(ctx.fetch.mock.calls.map(([url]) => url)).toEqual(['https://api.etrade.com/v1/accounts/list.json']);
});

it('rejects conflicting account and environment links and does not repeat cancellation', async () => {
  for (const details of [
    'https://api.etrade.com/v1/accounts/AB_cd/orders/981',
    'https://apisb.etrade.com/v1/accounts/OTHER/orders/981',
  ]) {
    const candidate = orders('OPEN');
    Object.assign(candidate.OrdersResponse.Order[0]!, { details });
    const ctx = context(accounts, candidate);
    await expect(driver.cancel(ctx, ref)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  }
  const pending = context(accounts, orders('CANCEL_REQUESTED'));
  expect(await driver.cancel(pending, ref)).toBe(false);
  expect(pending.fetch).toHaveBeenCalledTimes(2);
});

it('returns a definitive refusal for a blocked preview and leaves a pending cancel open', async () => {
  const ctx = context(accounts, { PreviewOrderResponse: { ...preview, Messages: {} } });
  await expect(driver.place(ctx, ticket)).rejects.toMatchObject({ code: 'rejected' });
  expect(ctx.fetch).toHaveBeenCalledTimes(2);
  expect(await driver.status(context(accounts, orders('CANCEL_REQUESTED')), ref)).toEqual({
    status: 'open',
    filledQty: 1,
    avgPrice: 119,
  });
});

it('collects active orders across markers and checks preview term before submission', async () => {
  const row = {
    orderType: 'EQ',
    orderId: 981,
    OrderDetail: [{ ...detail, status: 'OPEN', Instrument: [{ ...instrument, orderedQuantity: 2 }] }],
  };
  const first = { OrdersResponse: { Order: [row], marker: 'next' } };
  const ctx = context(accounts, first, orders('EXECUTED'));
  expect(await driver.openOrders!(ctx)).toEqual([
    { venueOrderId: '981', ticker: 'IBM', side: 'buy', qty: 2, price: 120, filledQty: 1, filledNotional: 119 },
  ]);
  await expect(driver.openOrders!(context(accounts, first, first))).rejects.toThrow();
  const gtc = context(accounts, { PreviewOrderResponse: preview });
  await expect(driver.place(gtc, { ...ticket, timeInForce: 'GTC' })).rejects.toMatchObject({ code: 'rejected' });
  expect(gtc.fetch).toHaveBeenCalledTimes(2);
});
