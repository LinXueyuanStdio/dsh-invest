import { createHash } from 'node:crypto';
import { identifier, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

const root = '/api/v0/equity';
function ticker(raw: string) {
  if (!/^[A-Z]{1,5}$/.test(raw)) throw new Error('Unsupported Trading 212 US symbol');
  return raw;
}

function orderId(value: unknown) {
  const id = identifier(value);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid Trading 212 order ID');
  return id;
}

async function request(ctx: BrokerContext, path: string, method = 'GET', body?: object) {
  const { apiKey, apiSecret } = ctx.credentials;
  if (!apiKey || !apiSecret || apiKey.includes(':')) throw new Error('Missing Trading 212 key pair');
  const origin = ctx.mode === 'live' ? 'https://live.trading212.com' : 'https://demo.trading212.com';
  const headers = {
    Authorization: 'Basic ' + Buffer.from(apiKey + ':' + apiSecret).toString('base64'),
    'Content-Type': 'application/json',
  };
  const response = await ctx.fetch(origin + root + path, { method, headers, body: JSON.stringify(body) });
  if (response.status === 404 && method === 'GET' && path.startsWith('/orders/')) return undefined;
  if (response.status !== 200) throw new Error('Trading 212 request failed');
  // 复用公共解析器保留 64 位订单号。
  return parseJson(await response.text());
}

// 摘要限频为每 5 秒一次。每个执行操作有独立的 ctx，只在同一次操作中复用已验证的身份。
const checked = new WeakMap<BrokerContext, string>();
function identity(ctx: BrokerContext) {
  const { accountId, apiKey, apiSecret } = ctx.credentials;
  return createHash('sha256')
    .update(JSON.stringify([ctx.mode, accountId, apiKey, apiSecret]))
    .digest('hex');
}
async function summary(ctx: BrokerContext) {
  const result = record(await request(ctx, '/account/summary'));
  if (result.currency !== 'USD' || identifier(result.id) !== ctx.credentials.accountId) {
    throw new Error('Trading 212 requires the configured USD account');
  }
  return result;
}

const states = new Map<string, Progress['status']>([
  ['NEW', 'open'],
  ['CONFIRMED', 'open'],
  ['PARTIALLY_FILLED', 'open'],
  ['CANCELLING', 'open'],
  ['FILLED', 'filled'],
  ['CANCELLED', 'canceled'],
  ['REJECTED', 'rejected'],
]);

function progress(row: Record<string, unknown>, id: string): Progress {
  if (
    orderId(row.id) !== id ||
    row.type !== 'LIMIT' ||
    row.currency !== 'USD' ||
    row.timeInForce !== 'DAY' ||
    row.initiatedFrom !== 'API' ||
    row.strategy !== 'QUANTITY' ||
    !/^[A-Z]{1,5}_US_EQ$/.test(identifier(row.ticker))
  )
    throw new Error('Unexpected Trading 212 order');
  return { status: states.get(identifier(row.status)) ?? 'unknown', filledQty: Math.abs(number(row.filledQuantity)) };
}

async function status(ctx: BrokerContext, ref: OrderRef): Promise<Progress> {
  const id = orderId(ref.venueOrderId);
  const active = await request(ctx, '/orders/' + id);
  let result = active == null ? undefined : progress(record(active), id);
  if (result?.filledQty === 0) return result;

  // 活动委托没有均价。历史记录每笔成交一行，须按成交号去重并对齐累计数量。
  const seen = new Set<string>();
  let qty = 0;
  let cost = 0;
  let path = '/history/orders?limit=50';
  for (let page = 0; page < 10; page++) {
    const history = record(await request(ctx, path));
    for (const item of list(history.items)) {
      const order = record(item.order);
      if (identifier(order.id) !== id) continue;
      const current = progress(order, id);
      result ??= current;
      if (current.status !== result.status || current.filledQty !== result.filledQty) {
        throw new Error('Trading 212 history changed while reading');
      }
      if (!result.filledQty) return result;
      const fill = record(item.fill);
      const key = identifier(fill.id);
      if (seen.has(key)) throw new Error('Repeated Trading 212 fill');
      seen.add(key);
      const amount = Math.abs(number(fill.quantity));
      const price = number(fill.price);
      if (fill.type !== 'TRADE' || amount <= 0 || price <= 0) throw new Error('Unsupported Trading 212 fill');
      qty += amount;
      cost += amount * price;
    }
    if (result && qty === result.filledQty) return { ...result, avgPrice: cost / qty };
    const next = history.nextPagePath;
    if (typeof next !== 'string' || !/^\/api\/v0\/equity\/history\/orders\?[\w=&%-]+$/.test(next)) break;
    path = next.slice(root.length);
  }
  throw new Error('Incomplete Trading 212 order history');
}

export const driver: BrokerDriver = {
  id: 'trading212',
  label: 'Trading 212',
  currency: 'USD',
  modes: ['testnet', 'live'],
  ticker,
  fields: [
    { key: 'accountId', label: 'Account ID', secret: true, required: true },
    { key: 'apiKey', label: 'API key', secret: true, required: true },
    { key: 'apiSecret', label: 'API secret', secret: true, required: true },
  ],
  async snapshot(ctx) {
    checked.delete(ctx);
    const account = await summary(ctx);
    const cash = record(account.cash);
    const availableCash = number(cash.availableToTrade);
    const positions = list(await request(ctx, '/positions'));
    const result = {
      cash: availableCash + number(cash.inPies) + number(cash.reservedForOrders),
      availableCash,
      equity: number(account.totalValue),
      positions: positions.map((row) => {
        const instrument = record(row.instrument);
        const symbol = identifier(instrument.ticker);
        if (instrument.currency !== 'USD' || !symbol.endsWith('_US_EQ')) throw new Error('Expected a US equity');
        return {
          ticker: ticker(symbol.slice(0, -6)),
          qty: number(row.quantity),
          availableQty: number(row.quantityAvailableForTrading),
          avgPrice: number(row.averagePricePaid),
        };
      }),
    };
    checked.set(ctx, identity(ctx));
    return result;
  },
  async place(ctx, ticket) {
    const proof = checked.get(ctx);
    checked.delete(ctx);
    if (proof !== identity(ctx)) await summary(ctx);
    const symbol = ticker(ticket.ticker) + '_US_EQ';
    const quantity = ticket.side === 'sell' ? -ticket.qty : ticket.qty;
    const order = record(
      await request(ctx, '/orders/limit', 'POST', {
        ticker: symbol,
        quantity,
        timeValidity: 'DAY',
        limitPrice: ticket.price,
      }),
    );
    if (
      order.ticker !== symbol ||
      order.type !== 'LIMIT' ||
      order.side !== ticket.side.toUpperCase() ||
      order.currency !== 'USD' ||
      identifier(order.status) === 'REJECTED'
    )
      throw new Error('Unexpected Trading 212 submission');
    return orderId(order.id);
  },
  async status(ctx, ref) {
    await summary(ctx);
    return status(ctx, ref);
  },
  async cancel(ctx, ref) {
    await summary(ctx);
    const id = orderId(ref.venueOrderId);
    // 撤单前用未结清单核对委托。单笔查询另有限频，留给撤单后的确认。
    const active = list(await request(ctx, '/orders')).filter((row) => identifier(row.id) === id);
    if (!active.length) return (await status(ctx, ref)).status === 'canceled';
    const candidate = active[0];
    if (
      active.length !== 1 ||
      !candidate ||
      candidate.status === 'CANCELLING' ||
      progress(candidate, id).status !== 'open'
    )
      return false;
    await request(ctx, '/orders/' + id, 'DELETE');
    return (await status(ctx, ref)).status === 'canceled';
  },
};
