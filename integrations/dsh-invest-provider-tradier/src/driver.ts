import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

export function ticker(raw: string) {
  if (!/^[A-Z]{1,5}$/.test(raw)) throw executionError('not-covered', 'Unsupported Tradier symbol');
  return raw;
}

export async function request(ctx: BrokerContext, path: string, method = 'GET', body?: string) {
  const { accountId, accessToken } = ctx.credentials;
  if (!accountId || !/^[A-Za-z0-9]+$/.test(accountId) || !accessToken)
    throw executionError('unauthorized', 'Invalid Tradier credentials');
  const base = ctx.mode === 'live' ? 'https://api.tradier.com' : 'https://sandbox.tradier.com';
  const response = record(
    await json(ctx, base + '/v1/accounts/' + accountId + path, {
      method,
      body,
      headers: {
        Authorization: 'Bearer ' + accessToken,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }),
  );
  if (response.errors || response.error || response.fault) throw new Error('Tradier request failed');
  return response;
}

export async function balances(ctx: BrokerContext) {
  const balance = record((await request(ctx, '/balances')).balances);
  if (balance.account_number !== ctx.credentials.accountId || balance.account_type !== 'cash') {
    throw new Error('Expected the configured Tradier cash account');
  }
  return balance;
}

export function orderId(value: unknown) {
  const id = identifier(value);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid Tradier order ID');
  return id;
}

function orderStatusOf(raw: unknown): Progress['status'] {
  switch (raw) {
    case 'open':
    case 'pending':
    case 'pending_cancel':
    case 'partially_filled':
      return 'open';
    case 'filled':
      return 'filled';
    case 'canceled':
      return 'canceled';
    case 'expired':
      return 'expired';
    case 'rejected':
      return 'rejected';
    default:
      return 'unknown';
  }
}

function isOrderType(raw: unknown) {
  return raw === 'limit' || raw === 'market' || raw === 'stop' || raw === 'stop_limit';
}

export async function lookup(ctx: BrokerContext, ref: OrderRef) {
  const order = record((await request(ctx, '/orders/' + orderId(ref.venueOrderId) + '?includeTags=true')).order);
  if (
    orderId(order.id) !== ref.venueOrderId ||
    order.class !== 'equity' ||
    !isOrderType(order.type) ||
    order.duration !== 'day' ||
    (order.tag != null && order.tag !== ref.clientOrderId)
  )
    throw new Error('Unexpected Tradier order');
  const filledQty = number(order.exec_quantity);
  const progress: Progress = {
    status: orderStatusOf(order.status),
    filledQty,
    avgPrice: filledQty ? number(order.avg_fill_price) : undefined,
  };
  return { order, progress, tag: order.tag, pendingCancel: order.status === 'pending_cancel' };
}

export const driver: BrokerDriver = {
  id: 'tradier',
  label: 'Tradier',
  currency: 'USD',
  modes: ['testnet', 'live'],
  ticker,
  marketOrders: true,
  stopOrders: true,
  fields: [
    { key: 'accountId', label: 'Account ID', secret: true, required: true },
    { key: 'accessToken', label: 'Access token', secret: true, required: true },
    {
      key: 'streamOrders',
      label: 'Beta 订单推送填 STREAM / Type STREAM for beta order events',
      required: false,
      secret: false,
    },
  ],
  async snapshot(ctx) {
    const balance = await balances(ctx);
    const raw = (await request(ctx, '/positions')).positions;
    // Tradier XML → JSON 有单个对象和数组两种形状。空结果须再与持仓市值核对。
    const rows = raw === 'null' || raw === null ? [] : record(raw).position;
    const positions = Array.isArray(rows) ? list(rows) : [record(rows)];
    if (!positions.length && (number(balance.long_market_value) !== 0 || number(balance.short_market_value) !== 0)) {
      throw new Error('Missing Tradier positions');
    }
    return {
      cash: number(balance.total_cash),
      availableCash: number(record(balance.cash).cash_available),
      equity: number(balance.total_equity),
      positions: positions.map((row) => {
        const qty = number(row.quantity);
        if (qty <= 0) throw new Error('Unsupported Tradier position');
        return { ticker: ticker(identifier(row.symbol)), qty, avgPrice: number(row.cost_basis) / qty };
      }),
    };
  },
  async openOrders(ctx) {
    await balances(ctx);
    const orders: OpenOrder[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= 10; page++) {
      const raw = (await request(ctx, '/orders?includeTags=true&limit=1000&page=' + page)).orders;
      const rows = record(raw).order;
      const batch = Array.isArray(rows) ? list(rows) : [record(rows)];
      for (const row of batch) {
        const venueOrderId = orderId(row.id);
        const status = orderStatusOf(row.status);
        if (
          seen.has(venueOrderId) ||
          status === 'unknown' ||
          (row.account_number != null && row.account_number !== ctx.credentials.accountId)
        )
          throw new Error('Inconsistent Tradier orders');
        seen.add(venueOrderId);
        if (status !== 'open') continue;
        if (row.class !== 'equity' || !isOrderType(row.type) || (row.side !== 'buy' && row.side !== 'sell'))
          throw new Error('Unsupported Tradier open order');
        const filledQty = number(row.exec_quantity);
        orders.push({
          venueOrderId,
          clientOrderId: row.tag == null ? undefined : identifier(row.tag),
          ticker: ticker(identifier(row.symbol)),
          side: row.side,
          qty: number(row.quantity),
          type: row.type === 'market' || row.type === 'stop' ? 'market' : 'limit',
          price: row.type === 'market' || row.type === 'stop' ? 0 : number(row.price),
          ...(row.type === 'stop' || row.type === 'stop_limit' ? { triggerPrice: number(row.stop_price) } : {}),
          filledQty,
          filledNotional: filledQty ? filledQty * number(row.avg_fill_price) : 0,
        });
      }
      if (batch.length < 1000) return orders;
    }
    throw new Error('Incomplete Tradier orders');
  },
  async place(ctx, ticket, preflight) {
    const market = ticket.type === 'market';
    const type = ticket.stopPrice === undefined ? (market ? 'market' : 'limit') : market ? 'stop' : 'stop_limit';
    const form = new URLSearchParams({
      class: 'equity',
      symbol: ticker(ticket.ticker),
      type,
      side: ticket.side,
      quantity: String(ticket.qty),
      ...(market ? {} : { price: String(ticket.price) }),
      ...(ticket.stopPrice === undefined ? {} : { stop: String(ticket.stopPrice) }),
      duration: 'day',
      tag: ticket.clientOrderId,
    });
    if (preflight?.context !== ctx) await balances(ctx);
    const order = record((await request(ctx, '/orders', 'POST', form.toString())).order);
    if (order.status === 'rejected') throw executionError('rejected', 'Tradier rejected the order.');
    if (order.status !== 'ok') throw new Error('Unconfirmed Tradier submission');
    return orderId(order.id);
  },
  async status(ctx, ref) {
    return (await lookup(ctx, ref)).progress;
  },
  async cancel(ctx, ref) {
    const { progress, tag, pendingCancel } = await lookup(ctx, ref);
    if (pendingCancel || progress.status !== 'open') return progress.status === 'canceled';
    if (tag !== ref.clientOrderId) throw new Error('Missing Tradier order tag');
    const order = record((await request(ctx, '/orders/' + ref.venueOrderId, 'DELETE')).order);
    if (orderId(order.id) !== ref.venueOrderId || !['ok', 'pending_cancel'].includes(identifier(order.status)))
      return false;
    return (await lookup(ctx, ref)).progress.status === 'canceled';
  },
};
