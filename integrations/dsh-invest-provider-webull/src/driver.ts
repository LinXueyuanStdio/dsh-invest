import { createHash, createHmac, randomUUID } from 'node:crypto';
import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function account(ctx: BrokerContext) {
  const id = identifier(ctx.credentials.accountId);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Invalid account');
  return id;
}
function ticker(raw: string) {
  if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(raw)) throw Error('Expected a US ticker');
  return raw;
}
export function signed(
  host: string,
  path: string,
  query: Record<string, string>,
  body: string | undefined,
  key: string,
  secret: string,
  nonce: string,
  now: number,
) {
  const fields = {
    host,
    'x-app-key': key,
    'x-timestamp': new Date(now).toISOString().split('.')[0] + 'Z',
    'x-signature-algorithm': 'HMAC-SHA256',
    'x-signature-version': '1.0',
    'x-signature-nonce': nonce,
  };
  const params = Object.entries({ ...fields, ...query })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => k + '=' + v)
    .join('&');
  const input = path + '&' + params + (body ? '&' + createHash('sha256').update(body).digest('hex').toUpperCase() : '');
  const signature = createHmac('sha256', secret + '&')
    .update(encodeURIComponent(input))
    .digest('base64');
  return { ...fields, 'x-signature': signature, 'x-version': 'v3' };
}
async function request(ctx: BrokerContext, path: string, query: Record<string, string>, payload?: object) {
  const { appKey, appSecret, token, connectToken } = ctx.credentials;
  if (connectToken ? appKey || appSecret || token : !appKey || !appSecret) {
    throw executionError('unauthorized', 'Expected one Webull authentication method.');
  }
  const sandbox = ctx.mode === 'testnet';
  const host = connectToken
    ? sandbox
      ? 'oauth-open-api.sandbox.webull.com'
      : 'us-oauth-open-api.webull.com'
    : sandbox
      ? 'api.sandbox.webull.com'
      : 'api.webull.com';
  const body = payload ? JSON.stringify(payload) : undefined;
  const headers: Record<string, string> = connectToken
    ? { Authorization: 'Bearer ' + identifier(connectToken), Accept: 'application/json', 'x-version': 'v3' }
    : signed(
        host,
        path,
        query,
        body,
        identifier(appKey),
        identifier(appSecret),
        randomUUID().replaceAll('-', ''),
        ctx.now(),
      );
  const search = new URLSearchParams(query).toString();
  return json(ctx, 'https://' + host + path + (search ? '?' + search : ''), {
    method: body ? 'POST' : 'GET',
    body,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      ...(token ? { 'x-access-token': token } : {}),
      ...(body ? { category: 'US_EQUITY' } : {}),
    },
  });
}
function client(ctx: BrokerContext, raw: string) {
  return createHash('sha256')
    .update(JSON.stringify([ctx.mode, account(ctx), identifier(raw)]))
    .digest('hex')
    .slice(0, 32);
}
function refOf(ctx: BrokerContext, ref: OrderRef) {
  const client_order_id = client(ctx, ref.clientOrderId);
  if (client_order_id !== ref.venueOrderId) throw Error('Order mismatch');
  return { account_id: account(ctx), client_order_id };
}
const states: Record<string, Progress['status']> = {
  FILLED: 'filled',
  CANCELLED: 'canceled',
  CANCELED: 'canceled',
  EXPIRED: 'expired',
  REJECTED: 'rejected',
  PARTIALLY_FILLED: 'open',
  SUBMITTED: 'open',
  WORKING: 'open',
  PENDING: 'open',
  PARTIAL_FILLED: 'open',
  NEW: 'open',
};

async function status(ctx: BrokerContext, ref: OrderRef): Promise<Progress> {
  const query = refOf(ctx, ref);
  const detail = record(await request(ctx, '/trading/orders/get', query));
  const rows = detail.orders === undefined ? [detail] : list(detail.orders);
  const order = rows[0];
  if (
    !order ||
    rows.length !== 1 ||
    (detail.account_id !== undefined && detail.account_id !== query.account_id) ||
    order.client_order_id !== query.client_order_id ||
    (order.account_id !== undefined && order.account_id !== query.account_id)
  )
    throw Error('Order mismatch');
  const state = identifier(order.status);
  const status = Object.hasOwn(states, state) ? states[state]! : 'unknown';
  const filledQty = number(order.filled_quantity);
  const qty = order.quantity === undefined ? undefined : number(order.quantity);
  const avgPrice = filledQty ? number(order.filled_price) : undefined;
  if (
    !Number.isSafeInteger(filledQty) ||
    filledQty < 0 ||
    (avgPrice !== undefined && avgPrice <= 0) ||
    (qty !== undefined && (!Number.isSafeInteger(qty) || qty <= 0 || filledQty > qty)) ||
    (status === 'filled' && (filledQty === 0 || (qty !== undefined && filledQty !== qty))) ||
    (status === 'open' && filledQty === qty)
  )
    throw Error('Inconsistent Webull fill');
  return { status, filledQty, ...(avgPrice === undefined ? {} : { avgPrice }) };
}
export const driver: BrokerDriver = {
  id: 'webull',
  label: 'Webull US',
  currency: 'USD',
  modes: ['testnet', 'live'],
  ticker,
  fields: [
    { key: 'accountId', label: 'US cash account ID', secret: true, required: true },
    { key: 'appKey', label: 'Individual App Key', secret: true, required: false },
    { key: 'appSecret', label: 'Individual App Secret', secret: true, required: false },
    { key: 'token', label: 'Individual 2FA access token', secret: true, required: false },
    { key: 'connectToken', label: 'Or Webull Connect OAuth token', secret: true, required: false },
  ],
  async snapshot(ctx) {
    const account_id = account(ctx);
    const accounts = list(await request(ctx, '/trading/accounts/list', {})).filter((a) => a.account_id === account_id);
    if (accounts.length !== 1 || accounts[0]?.account_type !== 'CASH') throw Error('Expected one cash account');
    const balances = record(
      await request(ctx, '/trading/assets/balances/get', { account_id, total_asset_currency: 'USD' }),
    );
    const assets = list(balances.account_currency_assets);
    if (
      assets.length !== 1 ||
      assets[0]?.currency !== 'USD' ||
      (balances.account_id !== undefined && balances.account_id !== account_id)
    )
      throw Error('Expected USD account');
    const asset = assets[0];
    const raw = await request(ctx, '/trading/assets/positions/list', { account_id });
    const page = Array.isArray(raw) ? { positions: raw } : record(raw);
    if (page.has_more || page.next_page_token) throw Error('Incomplete positions');
    const rows = list(page.positions);
    return {
      cash: number(asset.cash_balance),
      availableCash: number(asset.settled_cash),
      positions: rows.map((row) => {
        if (row.currency !== 'USD' || row.instrument_type !== 'EQUITY' || row.side === 'SHORT')
          throw Error('Expected cash stock');
        return {
          ticker: ticker(identifier(row.symbol)),
          qty: number(row.quantity),
          avgPrice: number(row.cost_price),
          availableQty: number(row.available_quantity),
        };
      }),
    };
  },
  async place(ctx, order) {
    const client_order_id = client(ctx, order.clientOrderId);
    const result = record(
      await request(
        ctx,
        '/trading/orders/place',
        {},
        {
          account_id: account(ctx),
          new_orders: [
            {
              client_order_id,
              symbol: ticker(order.ticker),
              instrument_type: 'EQUITY',
              market: 'US',
              order_type: 'LIMIT',
              limit_price: String(order.price),
              quantity: String(order.qty),
              support_trading_session: 'CORE',
              side: order.side.toUpperCase(),
              time_in_force: 'DAY',
              entrust_type: 'QTY',
            },
          ],
        },
      ),
    );
    if (
      result.client_order_id !== client_order_id ||
      (result.account_id !== undefined && result.account_id !== account(ctx))
    ) {
      throw Error('Unconfirmed order');
    }
    if (result.status === 'REJECTED') throw executionError('rejected', 'Webull rejected the order.');
    return client_order_id;
  },
  status,
  async cancel(ctx, ref) {
    const current = await status(ctx, ref);
    if (current.status !== 'open') return current.status === 'canceled';
    await request(ctx, '/trading/orders/cancel', {}, refOf(ctx, ref));
    return (await status(ctx, ref)).status === 'canceled';
  },
};
