import { createHash, createHmac, randomBytes } from 'node:crypto';
import { checkHttpStatus, executionError, identifier, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(raw: string) {
  if (!/^[A-Z]{1,5}$/.test(raw)) throw executionError('not-covered', 'Unsupported E*TRADE stock symbol');
  return raw;
}

function numeric(value: unknown) {
  const id = identifier(value);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid E*TRADE identifier');
  return id;
}

function escape(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

// RFC 5849 §3.4。JSON 正文不参与 OAuth 的参数规范化，URL 查询参数必须参与。
function authorization(ctx: BrokerContext, method: string, url: URL) {
  const credentials = ctx.credentials;
  const oauth = {
    oauth_consumer_key: identifier(credentials.consumerKey),
    oauth_token: identifier(credentials.accessToken),
    oauth_nonce: randomBytes(16).toString('hex'),
    oauth_timestamp: String(Math.floor(ctx.now() / 1000)),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_version: '1.0',
  };
  const params = [...url.searchParams, ...Object.entries(oauth)]
    .map(([key, value]) => escape(key) + '=' + escape(value))
    .sort()
    .join('&');
  const base = [method, url.origin + url.pathname, params].map(escape).join('&');
  const secret = [credentials.consumerSecret, credentials.tokenSecret].map((v) => escape(identifier(v))).join('&');
  const signature = createHmac('sha1', secret).update(base).digest('base64');
  return (
    'OAuth ' +
    Object.entries({ ...oauth, oauth_signature: signature })
      .map(([key, value]) => key + '="' + escape(value) + '"')
      .join(', ')
  );
}

function endpoint(ctx: BrokerContext, path: string) {
  const origin = ctx.mode === 'live' ? 'https://api.etrade.com' : 'https://apisb.etrade.com';
  return new URL('/v1/accounts/' + path, origin);
}

async function call(ctx: BrokerContext, path: string, method = 'GET', body?: string) {
  const url = endpoint(ctx, path);
  const response = await ctx.fetch(url.href, {
    method,
    body,
    headers: {
      Authorization: authorization(ctx, method, url),
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });
  if (response.status === 204 && path.endsWith('/portfolio.json')) return undefined;
  checkHttpStatus(response.status, 200);
  const data = record(parseJson(await response.text()));
  if (data.Error || data.error) throw new Error('E*TRADE error response');
  return data;
}

function single(value: unknown) {
  const rows = list(value);
  if (rows.length !== 1 || !rows[0]) throw new Error('Expected one E*TRADE record');
  return rows[0];
}

async function account(ctx: BrokerContext) {
  const id = identifier(ctx.credentials.accountId);
  const response = record((await call(ctx, 'list.json'))?.AccountListResponse);
  const row = single(list(record(response.Accounts).Account).filter((a) => a.accountId === id));
  const key = identifier(row.accountIdKey);
  if (
    !/^[a-zA-Z0-9_-]+$/.test(key) ||
    row.accountStatus !== 'ACTIVE' ||
    row.accountMode !== 'CASH' ||
    row.institutionType !== 'BROKERAGE'
  )
    throw new Error('Expected an active E*TRADE brokerage cash account');
  return { id, key };
}

const terms = { GTC: 'GOOD_UNTIL_CANCEL', IOC: 'IMMEDIATE_OR_CANCEL', FOK: 'FILL_OR_KILL' };
function details(order: Record<string, unknown>) {
  const instrument = single(order.Instrument);
  const product = record(instrument.Product);
  if (
    !['GOOD_FOR_DAY', ...Object.values(terms)].includes(identifier(order.orderTerm)) ||
    order.priceType !== 'LIMIT' ||
    order.marketSession !== 'REGULAR' ||
    product.securityType !== 'EQ'
  )
    throw new Error('Unexpected E*TRADE order details');
  return { instrument, product };
}

function orderStatusOf(raw: unknown): Progress['status'] {
  switch (raw) {
    case 'OPEN':
    case 'CANCEL_REQUESTED':
      return 'open';
    case 'CANCELLED':
      return 'canceled';
    case 'EXECUTED':
      return 'filled';
    case 'REJECTED':
      return 'rejected';
    case 'EXPIRED':
      return 'expired';
    default:
      return 'unknown';
  }
}

async function* orderPages(ctx: BrokerContext, key: string) {
  const query = new URLSearchParams({ count: '100' });
  const seen = new Set<string>();
  for (let page = 0; page < 10; page++) {
    const result = record((await call(ctx, key + '/orders.json?' + query))?.OrdersResponse);
    yield list(result.Order);
    if (result.marker == null || result.marker === '') {
      if (result.next) throw new Error('Missing E*TRADE marker');
      return;
    }
    const marker = identifier(result.marker);
    if (seen.has(marker)) break;
    seen.add(marker);
    query.set('marker', marker);
  }
  throw new Error('Incomplete E*TRADE order list');
}

function equityOrder(ctx: BrokerContext, key: string, order: Record<string, unknown>) {
  const venueOrderId = numeric(order.orderId);
  const expected = endpoint(ctx, key + '/orders/' + venueOrderId).href;
  if (
    order.orderType !== 'EQ' ||
    (order.details != null && order.details !== expected && order.details !== expected + '.json')
  )
    throw new Error('Unexpected E*TRADE equity order');
  const detail = single(order.OrderDetail);
  const { instrument, product } = details(detail);
  const filledQty = number(instrument.filledQuantity);
  const progress: Progress = {
    status: orderStatusOf(detail.status),
    filledQty,
    avgPrice: filledQty ? number(instrument.averageExecutionPrice) : undefined,
  };
  return { venueOrderId, detail, instrument, product, progress, pendingCancel: detail.status === 'CANCEL_REQUESTED' };
}

async function lookup(ctx: BrokerContext, key: string, ref: OrderRef) {
  const id = numeric(ref.venueOrderId);
  for await (const rows of orderPages(ctx, key)) {
    const matches = rows.filter((row) => identifier(row.orderId) === id);
    if (matches.length) return equityOrder(ctx, key, single(matches));
  }
  throw new Error('E*TRADE order not found in recent orders');
}

export const driver: BrokerDriver = {
  id: 'etrade',
  label: 'E*TRADE',
  currency: 'USD',
  timeInForces: ['GTC', 'IOC', 'FOK'],
  modes: ['testnet', 'live'],
  ticker,
  fields: [
    { key: 'accountId', label: 'Account ID', secret: true, required: true },
    { key: 'consumerKey', label: 'Consumer key', secret: true, required: true },
    { key: 'consumerSecret', label: 'Consumer secret', secret: true, required: true },
    { key: 'accessToken', label: 'OAuth access token', secret: true, required: true },
    { key: 'tokenSecret', label: 'OAuth token secret', secret: true, required: true },
  ],
  async snapshot(ctx) {
    const { id, key } = await account(ctx);
    const data = await call(ctx, key + '/balance.json?instType=BROKERAGE&realTimeNAV=true');
    const balance = record(data?.BalanceResponse);
    if (balance.accountId !== id || balance.accountMode !== 'CASH') throw new Error('Unexpected E*TRADE balance');
    const computed = record(balance.Computed);
    const result = await call(ctx, key + '/portfolio.json');
    const portfolio = result && single(record(result.PortfolioResponse).AccountPortfolio);
    if (
      portfolio &&
      (portfolio.accountId !== id ||
        portfolio.next ||
        portfolio.nextPageNo ||
        (portfolio.totalNoOfPages != null && number(portfolio.totalNoOfPages) !== 1))
    ) {
      throw new Error('Unexpected or incomplete E*TRADE portfolio');
    }
    const positions = portfolio ? list(portfolio.Position) : [];
    const values = computed.RealTimeValues == null ? undefined : record(computed.RealTimeValues);
    if (!positions.length && values && number(values.netMv) !== 0) throw new Error('Missing E*TRADE positions');
    return {
      cash: number(computed.cashBalance),
      availableCash: number(computed.cashAvailableForInvestment),
      equity: values && number(values.totalAccountValue),
      positions: positions.map((row) => {
        const product = record(row.Product);
        if (product.securityType !== 'EQ' || row.positionType !== 'LONG' || (row.accountId && row.accountId !== id)) {
          throw new Error('Unsupported E*TRADE position');
        }
        return {
          ticker: ticker(identifier(product.symbol)),
          qty: number(row.quantity),
          avgPrice: number(row.pricePaid),
          markPrice: row.marketValue == null ? undefined : number(row.marketValue) / number(row.quantity),
        };
      }),
    };
  },
  async openOrders(ctx) {
    const { key } = await account(ctx);
    const orders: OpenOrder[] = [];
    for await (const batch of orderPages(ctx, key)) {
      for (const row of batch) {
        const state = orderStatusOf(single(row.OrderDetail).status);
        if (state === 'unknown') throw new Error('Unknown E*TRADE order state');
        if (state !== 'open') continue;
        const { venueOrderId, detail, instrument, product, progress } = equityOrder(ctx, key, row);
        if (instrument.orderAction !== 'BUY' && instrument.orderAction !== 'SELL')
          throw new Error('Unsupported E*TRADE order action');
        orders.push({
          venueOrderId,
          ticker: ticker(identifier(product.symbol)),
          side: instrument.orderAction === 'BUY' ? 'buy' : 'sell',
          qty: number(instrument.orderedQuantity),
          price: number(detail.limitPrice),
          filledQty: progress.filledQty,
          filledNotional: progress.filledQty * (progress.avgPrice ?? 0),
        });
      }
    }
    return orders;
  },
  async place(ctx, ticket) {
    const { id, key } = await account(ctx);
    const request = {
      orderType: 'EQ',
      clientOrderId: createHash('sha256').update(ticket.clientOrderId).digest('hex').slice(0, 20),
      Order: [
        {
          allOrNone: 'false',
          priceType: 'LIMIT',
          orderTerm: ticket.timeInForce ? terms[ticket.timeInForce] : 'GOOD_FOR_DAY',
          marketSession: 'REGULAR',
          limitPrice: String(ticket.price),
          Instrument: [
            {
              Product: { securityType: 'EQ', symbol: ticker(ticket.ticker) },
              orderAction: ticket.side.toUpperCase(),
              quantityType: 'QUANTITY',
              quantity: String(ticket.qty),
            },
          ],
        },
      ],
    };
    const preview = record(
      (await call(ctx, key + '/orders/preview.json', 'POST', JSON.stringify({ PreviewOrderRequest: request })))
        ?.PreviewOrderResponse,
    );
    const detail = single(preview.Order);
    const { product, instrument } = details(detail);
    if (
      preview.accountId !== id ||
      preview.orderType !== 'EQ' ||
      detail.orderTerm !== request.Order[0]!.orderTerm ||
      product.symbol !== ticket.ticker ||
      number(detail.limitPrice) !== ticket.price ||
      instrument.orderAction !== ticket.side.toUpperCase() ||
      number(instrument.quantity) !== ticket.qty ||
      detail.messages ||
      detail.Messages ||
      preview.Messages ||
      preview.messages
    ) {
      throw executionError('rejected', 'E*TRADE preview requires review');
    }
    const previewId = numeric(single(preview.PreviewIds).previewId);
    const placed = record(
      (
        await call(
          ctx,
          key + '/orders/place.json',
          'POST',
          JSON.stringify({
            PlaceOrderRequest: { ...request, PreviewIds: [{ previewId }] },
          }),
        )
      )?.PlaceOrderResponse,
    );
    if (placed.accountId !== id || placed.orderType !== 'EQ') throw new Error('Unexpected E*TRADE submission');
    return numeric(single(placed.OrderIds).orderId);
  },
  async status(ctx, ref) {
    return (await lookup(ctx, (await account(ctx)).key, ref)).progress;
  },
  async cancel(ctx, ref) {
    const { id, key } = await account(ctx);
    const { progress, pendingCancel } = await lookup(ctx, key, ref);
    if (pendingCancel || progress.status !== 'open') return progress.status === 'canceled';
    // 接口要求 int64，不能先转 JS Number。
    const body = '{"CancelOrderRequest":{"orderId":' + numeric(ref.venueOrderId) + '}}';
    const result = record((await call(ctx, key + '/orders/cancel.json', 'PUT', body))?.CancelOrderResponse);
    if (result.accountId !== id || numeric(result.orderId) !== ref.venueOrderId) return false;
    return (await lookup(ctx, key, ref)).progress.status === 'canceled';
  },
};
