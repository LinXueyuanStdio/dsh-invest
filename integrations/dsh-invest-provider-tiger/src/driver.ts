import { sign } from 'node:crypto';
import { executionError, identifier, json, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(value: string) {
  if (!/^[A-Z]{1,5}(?:\.[A-Z])?$/.test(value)) throw executionError('not-covered', 'Expected US stock symbol');
  return value;
}

function account(ctx: BrokerContext) {
  // 两个环境共用网关。官方综合账号 5–10 位数字，模拟账号 17 位数字。
  const id = identifier(ctx.credentials.accountId);
  const format = ctx.mode === 'testnet' ? /^\d{17}$/ : /^\d{5,10}$/;
  if (!format.test(id)) throw executionError('unauthorized', 'Tiger account and mode mismatch');
  return id;
}

async function call(ctx: BrokerContext, method: string, business = {}) {
  const { privateKey, tigerId, token } = ctx.credentials;
  if (!privateKey || !tigerId) throw executionError('unauthorized', 'Missing Tiger credentials');
  const now = new Date(ctx.now());
  const timestamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  const params: Record<string, string> = {
    tiger_id: tigerId,
    method,
    timestamp,
    charset: 'UTF-8',
    sign_type: 'RSA',
    version: '2.0',
    biz_content: JSON.stringify({ account: account(ctx), ...business }),
  };
  const canonical = Object.keys(params)
    .sort()
    .map((key) => key + '=' + params[key])
    .join('&');
  params.sign = sign('RSA-SHA1', Buffer.from(canonical), privateKey).toString('base64');
  const reply = record(
    await json(ctx, 'https://openapi.tigerfintech.com/gateway', {
      method: 'POST',
      body: JSON.stringify(params),
      headers: { 'Content-Type': 'application/json;charset=UTF-8', ...(token ? { Authorization: token } : {}) },
    }),
  );
  if (reply.code !== 0) throw new Error('Tiger request failed');
  return typeof reply.data === 'string' ? parseJson(reply.data) : reply.data;
}

function items(data: unknown) {
  if (Array.isArray(data)) return list(data);
  const envelope = record(data);
  const rows = list(envelope.items);
  if (
    envelope.nextPageToken ||
    envelope.hasMore ||
    (envelope.total !== undefined && number(envelope.total) !== rows.length)
  ) {
    throw new Error('Incomplete Tiger result');
  }
  return rows;
}

function checkStock(ctx: BrokerContext, row: Record<string, unknown>) {
  if (
    identifier(row.account) !== account(ctx) ||
    row.currency !== 'USD' ||
    row.secType !== 'STK' ||
    row.market !== 'US'
  ) {
    throw new Error('Unexpected Tiger market or account');
  }
}

function id(value: unknown) {
  const orderId = identifier(value);
  if (!/^[1-9]\d*$/.test(orderId)) throw new Error('Invalid Tiger order ID');
  return orderId;
}

function scaled(value: unknown, scale: unknown) {
  const digits = scale === undefined ? 0 : number(scale);
  if (!Number.isInteger(digits) || digits < 0 || digits > 12) throw new Error('Invalid Tiger quantity scale');
  const units = number(value);
  if (!Number.isSafeInteger(units)) throw executionError('unknown', 'Invalid Tiger quantity');
  return units / 10 ** digits;
}

function orderState(code: string): Progress['status'] {
  if (['Initial', 'Submitted', 'PendingSubmit', 'PendingCancel', '-1', '3', '5', '8'].includes(code)) return 'open';
  if (code === '6' || code === 'Filled') return 'filled';
  if (code === '4' || code === 'Cancelled') return 'canceled';
  if (code === '-2' || code === 'Invalid') return 'rejected';
  return 'unknown';
}

async function lookup(ctx: BrokerContext, ref: OrderRef): Promise<{ report: Progress; canCancel: boolean }> {
  const data = await call(ctx, 'orders', { id: id(ref.venueOrderId) });
  const rows = Array.isArray(data) || 'items' in record(data) ? items(data) : [record(data)];
  if (!rows.length) return { report: { status: 'unknown', filledQty: 0 }, canCancel: false };
  const row = rows[0]!;
  checkStock(ctx, row);
  if (rows.length !== 1 || id(row.id) !== ref.venueOrderId) throw new Error('Tiger order mismatch');
  const filledQty = scaled(row.filledQuantity, row.filledQuantityScale);
  const total = scaled(row.totalQuantity, row.totalQuantityScale);
  const state = identifier(row.status);
  const status = orderState(state);
  if (total <= 0 || filledQty < 0 || filledQty > total || (status === 'filled' && filledQty !== total))
    throw new Error('Invalid Tiger fills');
  const canCancel =
    filledQty < total &&
    (row.canCancel === undefined || row.canCancel === true) &&
    row.cancelStatus !== 'RECEIVED' &&
    state !== '3' &&
    state !== 'PendingCancel';
  return {
    canCancel,
    report: {
      status,
      filledQty,
      avgPrice: filledQty ? number(row.avgFillPrice) : undefined,
    },
  };
}

const stock = { sec_type: 'STK', market: 'US', currency: 'USD' };
export const driver: BrokerDriver = {
  id: 'tiger',
  label: 'Tiger Brokers',
  modes: ['testnet', 'live'],
  currency: 'USD',
  priceStep: 0.01,
  fields: [
    { key: 'accountId', label: 'Tiger account', required: true, secret: true },
    { key: 'tigerId', label: 'Tiger ID', required: true, secret: true },
    { key: 'privateKey', label: 'RSA private key (PEM)', required: true, secret: true, multiline: true },
    { key: 'token', label: 'Authorization token', required: false, secret: true },
  ],
  ticker,
  async snapshot(ctx) {
    const assets = record(await call(ctx, 'prime_assets'));
    if (identifier(assets.accountId) !== account(ctx)) throw executionError('unauthorized', 'Tiger assets mismatch');
    const segments = list(assets.segments).filter((s) => s.category === 'S');
    if (segments.length !== 1) throw new Error('Expected securities segment');
    const segment = segments[0]!;
    const currencies = list(segment.currencyAssets).filter((c) => c.currency === 'USD');
    if (currencies.length !== 1) throw new Error('Expected USD currency balance');
    const usd = currencies[0]!;
    return {
      cash: number(usd.cashBalance),
      availableCash: number(usd.cashAvailableForTrade),
      readOnly: ctx.mode === 'live' && String(segment.capability).toUpperCase() !== 'CASH',
      positions: items(await call(ctx, 'positions', stock)).map((row) => {
        checkStock(ctx, row);
        return {
          ticker: ticker(identifier(row.symbol)),
          avgPrice: number(row.averageCost),
          availableQty: number(row.salableQty),
          qty: row.positionQty === undefined ? scaled(row.position, row.positionScale) : number(row.positionQty),
        };
      }),
    };
  },
  async place(ctx, order) {
    const result = record(
      await call(ctx, 'place_order', {
        ...stock,
        symbol: ticker(order.ticker),
        action: order.side === 'buy' ? 'BUY' : 'SELL',
        order_type: 'LMT',
        total_quantity: order.qty,
        limit_price: order.price,
        time_in_force: 'DAY',
        outside_rth: false,
      }),
    );
    return id(result.id);
  },
  async status(ctx, ref) {
    return (await lookup(ctx, ref)).report;
  },
  async cancel(ctx, ref) {
    const { report, canCancel } = await lookup(ctx, ref);
    if (report.status !== 'open' || !canCancel) return report.status === 'canceled';
    const reply = record(await call(ctx, 'cancel_order', { id: ref.venueOrderId }));
    if (id(reply.id) !== ref.venueOrderId) throw new Error('Tiger cancel mismatch');
    return (await lookup(ctx, ref)).report.status === 'canceled';
  },
};
