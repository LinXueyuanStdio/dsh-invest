import { approved } from './preflight.ts';
import { describe, expect, it } from 'vitest';
import type { OrderIntent, ProviderCredentials, RestingOrder, TradingAccount } from 'dsh-invest';
import { createAlpacaExecutor, type AlpacaFetch } from '../src/host/executor.ts';

const credentials: ProviderCredentials = {
  async read() { return { apiKey: 'k', apiSecret: 's' }; },
  async write() {},
  async remove() {},
};
const account: TradingAccount = {
  id: 'acc-1', label: 'Alpaca', executorId: 'testnet:alpaca:stock', mode: 'testnet',
  defaultRiskRuleId: 'r', createdAt: 1, updatedAt: 2,
};

interface Call { url: string; method: string; body: Record<string, unknown> | undefined }
function fakeFetch(handler: (url: string, method: string) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetch: AlpacaFetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: init?.body === undefined ? undefined : JSON.parse(init.body) as Record<string, unknown>,
    });
    const reply = handler(url, method);
    return { status: reply.status, text: async () => reply.body === undefined ? '' : JSON.stringify(reply.body) };
  };
  return { calls, fetch: approved(fetch) };
}

const order = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'order-old',
  client_order_id: 'co-1',
  symbol: 'AAPL', side: 'buy', type: 'limit', status: 'new',
  qty: '2', filled_qty: '0', filled_avg_price: null,
  limit_price: '190.25', time_in_force: 'day',
  created_at: '2026-12-22T10:00:00Z',
  ...over,
});
const resting = (over: Partial<RestingOrder> = {}): RestingOrder => ({
  resting: true, clientOrderId: 'co-1', accountId: 'acc-1',
  instrument: { venue: 'alpaca', ticker: 'AAPL', market: 'stock' },
  side: 'buy', type: 'limit', qty: 2, price: 190.25, filledQty: 0, createdAt: 1,
  ...over,
});
const intent: OrderIntent = {
  clientOrderId: 'co-1', executorSessionId: 's', accountId: 'acc-1',
  instrument: { venue: 'alpaca', ticker: 'AAPL', market: 'stock' },
  side: 'buy', qty: 2, basis: 'test', type: 'limit', limitPrice: 190.25,
};

describe('Alpaca native modify', () => {
  it('PATCH /v2/orders/{id} 只带要改的字段，返回交易所新状态', async () => {
    const fake = fakeFetch((url, method) => {
      if (method === 'GET') return { status: 200, body: order() };
      if (method === 'PATCH') return {
        status: 200,
        body: order({ id: 'order-2', client_order_id: 'upstream-2', qty: '3', limit_price: '188', time_in_force: 'gtc' }),
      };
      return { status: 404, body: { message: 'not found' } };
    });
    const executor = createAlpacaExecutor({ credentials, fetch: fake.fetch, now: () => 123 });
    const view = await executor.modify!(account, resting(), { qty: 3, price: 188, timeInForce: 'GTC' });
    expect(fake.calls[1]).toMatchObject({
      url: 'https://paper-api.alpaca.markets/v2/orders/order-old',
      method: 'PATCH',
      body: { qty: '3', limit_price: '188', time_in_force: 'gtc' },
    });
    expect(view).toMatchObject({ status: 'open', filledQty: 0, venueOrderId: 'order-2' });
  });

  it('replace 换 client_order_id 后凭 alias 继续查单 / 列挂单 / 撤单', async () => {
    const fake = fakeFetch((url, method) => {
      if (method === 'PATCH') {
        return {
          status: 200,
          body: order({ id: 'order-2', client_order_id: 'upstream-2', qty: '3', limit_price: '188' }),
        };
      }
      if (url.includes('by_client_order_id')) {
        const id = new URL(url).searchParams.get('client_order_id');
        if (id === 'upstream-2') return { status: 200, body: order({ id: 'order-2', client_order_id: 'upstream-2', qty: '3', limit_price: '188' }) };
        return { status: 200, body: order() };
      }
      if (new URL(url).pathname === '/v2/orders' && method === 'GET') {
        return { status: 200, body: [order({ id: 'order-2', client_order_id: 'upstream-2', qty: '3', limit_price: '188' })] };
      }
      if (method === 'DELETE') return { status: 204 };
      return { status: 200, body: order() };
    });
    const executor = createAlpacaExecutor({ credentials, fetch: fake.fetch, now: () => 123 });
    await executor.modify!(account, resting(), { price: 188 });
    const status = await executor.orderStatus!(account, resting({ venueOrderId: 'order-2' }));
    expect(status.venueOrderId).toBe('order-2');
    const lookups = fake.calls.filter((entry) => entry.url.includes('by_client_order_id'));
    expect(lookups.at(-1)!.url).toContain('client_order_id=upstream-2');
    const rows = await executor.openOrders!(account) as Array<Record<string, unknown>>;
    expect(rows.map((row) => row['clientOrderId'])).toEqual(['co-1']);
    expect(await executor.cancel!(account, 'co-1')).toBe(true);
    expect(fake.calls.at(-1)).toMatchObject({ url: 'https://paper-api.alpaca.markets/v2/orders/order-2', method: 'DELETE' });
  });

  it('alias 映射可通过 executor state 持久化和恢复', async () => {
    const fake = fakeFetch((url, method) => {
      if (method === 'PATCH') {
        return { status: 200, body: order({ id: 'order-2', client_order_id: 'upstream-2' }) };
      }
      const id = new URL(url).searchParams.get('client_order_id');
      if (id === 'upstream-2') return { status: 200, body: order({ id: 'order-2', client_order_id: 'upstream-2' }) };
      return { status: 200, body: order() };
    });
    const first = createAlpacaExecutor({ credentials, fetch: fake.fetch });
    await first.modify!(account, resting(), { price: 188 });
    const state = JSON.parse(JSON.stringify(first.readState!('s')));
    const second = createAlpacaExecutor({ credentials, fetch: fake.fetch });
    second.restoreState!('s', state);
    const view = await second.orderStatus!(account, resting());
    expect(view.status).toBe('open');
    expect(view.venueOrderId).toBe('order-2');
  });

  it('改单前的校验：空改单、低于已成交、post-only', async () => {
    const fake = fakeFetch(() => ({ status: 200, body: order({ filled_qty: '1', filled_avg_price: '190' }) }));
    const executor = createAlpacaExecutor({ credentials, fetch: fake.fetch });
    await expect(executor.modify!(account, resting(), {})).rejects.toMatchObject({ code: 'rejected' });
    await expect(executor.modify!(account, resting(), { qty: 0.5 })).rejects.toMatchObject({ code: 'rejected' });
    await expect(executor.modify!(account, resting(), { postOnly: true })).rejects.toMatchObject({ code: 'not-covered' });
    expect(fake.calls.filter((entry) => entry.method === 'PATCH')).toHaveLength(0);
  });

  it('409/422 映射为 rejected，网络失败为 unknown', async () => {
    const rejected = createAlpacaExecutor({
      credentials,
      fetch: fakeFetch((_url, method) => method === 'PATCH'
        ? { status: 422, body: { message: 'order is not replaceable' } }
        : { status: 200, body: order() }).fetch,
    });
    await expect(rejected.modify!(account, resting(), { price: 180 })).rejects.toMatchObject({ code: 'rejected' });
    const down = createAlpacaExecutor({
      credentials,
      fetch: async () => { throw new Error('down'); },
    });
    await expect(down.modify!(account, resting(), { price: 180 })).rejects.toMatchObject({ code: 'unknown' });
  });

  it('place 记录 alias，随后 orderStatus 用上游 client_order_id 回查', async () => {
    const fake = fakeFetch((url, method) => {
      if (method === 'POST') return { status: 200, body: order({ client_order_id: 'upstream-placed' }) };
      if (url.includes('by_client_order_id')) {
        expect(new URL(url).searchParams.get('client_order_id')).toBe('upstream-placed');
        return { status: 200, body: order({ client_order_id: 'upstream-placed' }) };
      }
      return { status: 404, body: {} };
    });
    const executor = createAlpacaExecutor({ credentials, fetch: fake.fetch });
    await executor.place(intent, account);
    const view = await executor.orderStatus!(account, resting());
    expect(view.status).toBe('open');
  });
});
