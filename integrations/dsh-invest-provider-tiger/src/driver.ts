import { sign } from 'node:crypto';
import { executionError, identifier, json, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress, Ticket } from 'dsh-invest-broker';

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
    envelope.pageToken ||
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

async function lookup(
  ctx: BrokerContext,
  ref: OrderRef,
): Promise<{ report: Progress; canCancel: boolean; row?: Record<string, unknown>; total?: number }> {
  const data = await call(ctx, 'orders', { id: id(ref.venueOrderId) });
  const rows = Array.isArray(data) || 'items' in record(data) ? items(data) : [record(data)];
  if (!rows.length) return { report: { status: 'unknown', filledQty: 0 }, canCancel: false };
  const row = rows[0]!;
  checkStock(ctx, row);
  if (rows.length !== 1 || id(row.id) !== ref.venueOrderId) throw new Error('Tiger order mismatch');
  return { ...describeOrder(row), row };
}

function describeOrder(row: Record<string, unknown>) {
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
    row.replaceStatus !== 'RECEIVED' &&
    state !== '3' &&
    state !== 'PendingCancel';
  return {
    total,
    canCancel,
    report: {
      status,
      filledQty,
      avgPrice: filledQty ? number(row.avgFillPrice) : undefined,
    },
  };
}

const stock = { sec_type: 'STK', market: 'US', currency: 'USD' };
function limitOrder(order: Ticket, price: number, timeInForce: string) {
  return {
    ...stock,
    symbol: ticker(order.ticker),
    action: order.side === 'buy' ? 'BUY' : 'SELL',
    order_type: 'LMT',
    total_quantity: order.qty,
    limit_price: price,
    time_in_force: timeInForce,
    outside_rth: false,
  };
}
export const driver: BrokerDriver = {
  id: 'tiger',
  label: 'Tiger Brokers',
  modes: ['testnet', 'live'],
  currency: 'USD',
  priceStep: 0.01,
  timeInForces: ['GTC'],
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
      equity: segment.currency === 'USD' && segment.netLiquidation != null ? number(segment.netLiquidation) : undefined,
      availableCash: number(usd.cashAvailableForTrade),
      readOnly: ctx.mode === 'live' && String(segment.capability).toUpperCase() !== 'CASH',
      positions: items(await call(ctx, 'positions', stock)).map((row) => {
        checkStock(ctx, row);
        return {
          ticker: ticker(identifier(row.symbol)),
          avgPrice: number(row.averageCost),
          markPrice: row.latestPrice == null || number(row.latestPrice) === 0 ? undefined : number(row.latestPrice),
          availableQty: number(row.salableQty),
          qty: row.positionQty === undefined ? scaled(row.position, row.positionScale) : number(row.positionQty),
        };
      }),
    };
  },
  async openOrders(ctx) {
    // active_orders 不保证满页后仍有可用游标，满页不能当成完整列表。
    const limit = 100;
    const rows = items(await call(ctx, 'active_orders', { sec_type: 'STK', market: 'US', limit }));
    if (rows.length >= limit) throw new Error('Incomplete Tiger active orders');
    return rows.map((row) => {
      checkStock(ctx, row);
      const { total, report } = describeOrder(row);
      if (
        report.status !== 'open' ||
        (row.action !== 'BUY' && row.action !== 'SELL') ||
        (row.orderType !== 'LMT' && row.orderType !== 'MKT')
      )
        throw new Error('Unexpected Tiger active order');
      return {
        venueOrderId: id(row.id),
        ticker: ticker(identifier(row.symbol)),
        side: row.action === 'BUY' ? 'buy' : 'sell',
        type: row.orderType === 'LMT' ? 'limit' : 'market',
        qty: total,
        price: row.orderType === 'LMT' ? number(row.limitPrice) : 0,
        filledQty: report.filledQty,
        filledNotional: report.filledQty * (report.avgPrice ?? 0),
      };
    });
  },
  async place(ctx, order) {
    if (order.timeInForce !== undefined && order.timeInForce !== 'GTC')
      throw executionError('not-covered', 'Unsupported Tiger time in force');
    const result = record(await call(ctx, 'place_order', limitOrder(order, order.price, order.timeInForce ?? 'DAY')));
    return id(result.id);
  },
  async modifyPrice(ctx, ref, order, price) {
    const read = async (expectedPrice: number) => {
      const { row, total, report } = await lookup(ctx, ref);
      if (
        !row ||
        total !== order.qty ||
        row.symbol !== order.ticker ||
        row.action !== (order.side === 'buy' ? 'BUY' : 'SELL') ||
        row.orderType !== 'LMT' ||
        number(row.limitPrice) !== expectedPrice ||
        row.outsideRth !== false ||
        (row.timeInForce !== 'GTC' && row.timeInForce !== 'DAY') ||
        row.cancelStatus === 'RECEIVED' ||
        !['5', 'Submitted'].includes(identifier(row.status)) ||
        report.filledQty >= total
      )
        throw new Error('Unconfirmed Tiger order terms');
      return { row, report, timeInForce: row.timeInForce };
    };
    const before = await read(order.price);
    if (before.row.canModify !== true || before.row.replaceStatus === 'RECEIVED')
      throw executionError('rejected', 'Tiger order cannot be changed');
    const ack = record(
      await call(ctx, 'modify_order', { ...limitOrder(order, price, before.timeInForce), id: ref.venueOrderId }),
    );
    if (id(ack.id) !== ref.venueOrderId) throw new Error('Tiger modify mismatch');
    const after = await read(price);
    if (
      after.timeInForce !== before.timeInForce ||
      after.row.replaceStatus !== 'REPLACED' ||
      after.report.filledQty < before.report.filledQty
    )
      throw new Error('Tiger modification not confirmed');
    return after.report;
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
