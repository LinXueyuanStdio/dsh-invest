import { createHmac, randomBytes } from 'node:crypto';
import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(raw: string) {
  if (!/^\d{5}$/.test(raw) || raw === '00000') throw executionError('not-covered', 'Expected a five-digit HK symbol');
  return raw;
}

function account(ctx: BrokerContext) {
  const { accountId } = ctx.credentials;
  if (ctx.mode !== 'live' || !accountId || !/^P\d+$/.test(accountId))
    throw executionError('unauthorized', 'HK cash account required');
  return { AccountID: accountId, AccountType: 'U' };
}

function check(ctx: BrokerContext, row: Record<string, unknown>) {
  const expected = account(ctx);
  if (row.AccountID !== expected.AccountID || row.AccountType !== expected.AccountType)
    throw executionError('unauthorized', 'Chief account mismatch');
}

async function requestData(
  ctx: BrokerContext,
  path: string,
  method: 'GET' | 'POST',
  params: Record<string, string | number>,
) {
  const { appId, secret } = ctx.credentials;
  if (!appId || !secret || !/^[\w+/\-]+={0,2}$/.test(secret))
    throw executionError('unauthorized', 'Chief credentials required');
  const nonce = randomBytes(8).toString('hex');
  const timestamp = String(ctx.now());
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) query.set(key, String(value));
  query.sort();
  const data = method === 'GET' ? query.toString() : JSON.stringify(params);
  const sign = createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update('appid=' + appId + '.nonce=' + nonce + '.timestamp=' + timestamp + '.' + data)
    .digest('base64url');
  const url = 'http://127.0.0.1:9001/api/v1/' + path + (method === 'GET' ? '?' + data : '');
  const result = record(
    await json(ctx, url, {
      method,
      headers: { appid: appId, nonce, timestamp, sign, 'Content-Type': 'application/json' },
      body: method === 'POST' ? data : undefined,
    }),
  );
  if (result.code !== 0 && result.code !== 200) throw new Error('Chief request failed');
  return result.data;
}
async function request(
  ctx: BrokerContext,
  path: string,
  method: 'GET' | 'POST',
  params: Record<string, string | number>,
) {
  return record(await requestData(ctx, path, method, params));
}

function orderNo(value: unknown) {
  const id = identifier(value);
  if (!/^\d+$/.test(id) || /^0+$/.test(id)) throw new Error('Missing Chief order number');
  return id;
}

// Chief Open Link §4.1。未列明的状态不推测委托是否仍可撤销。
const openStates = new Set(
  [
    '101 111 113 121 122 123',
    '201 202 203 204 207 209 211 213 221 222 223 229',
    '301 311 313 321 322 323 329 QUEUE',
    '501 507 509 511 513 521 522 523 529',
    '601 611 613 621 622 623 629',
    '701 711 713 721 722 723 729',
    '901 911 913 921',
  ].flatMap((group) => group.split(' ')),
);

function orderState(code: string): Progress['status'] {
  if (openStates.has(code)) return 'open';
  if (['801', '802', '831', '832'].includes(code)) return 'filled';
  if (code === '205' || code === '402' || code === '403') return 'canceled';
  if (code === '401') return 'rejected';
  return 'unknown';
}

async function lookup(ctx: BrokerContext, ref: OrderRef): Promise<{ report: Progress; canCancel: boolean }> {
  account(ctx);
  const row = await request(ctx, 'stock/order/listSingle', 'GET', { OrderNo: orderNo(ref.venueOrderId) });
  check(ctx, row);
  if (orderNo(row.OrderNo) !== ref.venueOrderId || row.Exchange !== 'HKG' || row.Currency !== 'HKD') {
    throw new Error('Chief order mismatch');
  }
  return describeOrder(row);
}

function describeOrder(row: Record<string, unknown>) {
  const state = identifier(row.Status);
  const filledQty = number(row.CumQty);
  const total = number(row.OrderQty);
  const status = orderState(state);
  if (total <= 0 || filledQty < 0 || filledQty > total || (status === 'filled' && filledQty !== total))
    throw new Error('Invalid Chief fill');
  // 待撤仍是活动委托，但不能重复发起撤单。
  const canCancel =
    filledQty < total &&
    (row.CanCancel === undefined || row.CanCancel === 'Y') &&
    !['111', '211', '311', '511', '611', '711', '911'].includes(state);
  return {
    total,
    canCancel,
    report: {
      status,
      filledQty,
      avgPrice: filledQty ? number(row.AvgFilledPrice) : undefined,
    },
  };
}

async function status(ctx: BrokerContext, ref: OrderRef) {
  return (await lookup(ctx, ref)).report;
}

async function todayOrders(ctx: BrokerContext) {
  const owner = account(ctx);
  const data = await requestData(ctx, 'stock/order/list', 'POST', { ...owner, Exchange: 'HKG' });
  // §2.1 单笔示例的 data 是订单本身，且没有回显 AccountType。
  const rows = Array.isArray(data) ? list(data) : [record(data)];
  return rows.map((row) => {
    if (
      row.AccountID !== owner.AccountID ||
      (row.AccountType !== undefined && row.AccountType !== owner.AccountType) ||
      row.Exchange !== 'HKG' ||
      row.Currency !== 'HKD'
    )
      throw new Error('Unexpected Chief account or market');
    return row;
  });
}

export const driver: BrokerDriver = {
  id: 'chief',
  label: 'Chief Open Link',
  currency: 'HKD',
  modes: ['live'],
  priceStep: 0.001,
  fields: [
    { key: 'accountId', label: 'HK cash account (P…)', secret: true, required: true },
    { key: 'appId', label: 'APPID', secret: false, required: true },
    { key: 'secret', label: 'SECRET (Base64)', secret: true, required: true },
  ],
  ticker,
  async snapshot(ctx) {
    const id = account(ctx);
    const funds = await request(ctx, 'user/balance/summary', 'GET', id);
    check(ctx, funds);
    if (funds.Currency !== 'HKD') throw new Error('HKD balance required');
    const holdings = await request(ctx, 'user/balance/detail', 'POST', { ...id, Exchange: 'HK' });
    check(ctx, holdings);
    return {
      cash: number(funds.Ledger),
      availableCash: number(funds.curAvail),
      frozenCash: funds.CashHold == null ? undefined : number(funds.CashHold),
      equity: number(funds.NetAV),
      positions: list(holdings.instrumentBalanceDetailVos).map((row) => {
        check(ctx, row);
        if (row.Currency !== 'HKD' || row.Exchange !== 'HKG') throw new Error('Expected HKD holdings');
        return {
          ticker: ticker(identifier(row.Symbol)),
          qty: number(row.AllLedger),
          availableQty: number(row.MaxSellLedger),
          avgPrice: number(row.AvgPx),
          markPrice: row.RTPx == null || number(row.RTPx) === 0 ? undefined : number(row.RTPx),
        };
      }),
    };
  },
  async openOrders(ctx) {
    return (await todayOrders(ctx)).flatMap((row) => {
      const { total, report } = describeOrder(row);
      if (report.status === 'unknown') throw new Error('Unknown Chief order state');
      if (report.status !== 'open') return [];
      if ((row.Side !== 'B' && row.Side !== 'S') || (row.OrdType !== 'LL' && row.OrdType !== 'MO'))
        throw new Error('Unsupported Chief order');
      return [
        {
          venueOrderId: orderNo(row.OrderNo),
          ticker: ticker(identifier(row.Symbol)),
          side: row.Side === 'B' ? 'buy' : 'sell',
          type: row.OrdType === 'MO' ? 'market' : 'limit',
          qty: total,
          price: row.OrdType === 'MO' ? 0 : number(row.Price),
          filledQty: report.filledQty,
          filledNotional: report.filledQty * (report.avgPrice ?? 0),
        },
      ];
    });
  },
  async place(ctx, order) {
    const result = await request(ctx, 'stock/order/create', 'POST', {
      ...account(ctx),
      Exchange: 'HKG',
      Symbol: ticker(order.ticker),
      BuySell: order.side === 'buy' ? 'B' : 'S',
      Qty: String(order.qty),
      Price: String(order.price),
      OrderType: 'LL',
      Channel: 'K',
      IsHeld: 'N',
      TimeInForce: 'DAY',
    });
    if (result.RejectCode || String(result.Status) === '401') throw executionError('rejected', 'Chief rejected order');
    return orderNo(result.OrderNo);
  },
  async modifyPrice(ctx, ref, order, price) {
    // §2.6 详情的 Price 标注为最新成交价，委托价取自 §2.1 的当日订单。
    const read = async (expectedPrice: number) => {
      const matches = (await todayOrders(ctx)).filter((row) => orderNo(row.OrderNo) === ref.venueOrderId);
      const row = matches[0];
      if (
        matches.length !== 1 ||
        !row ||
        row.OrdType !== 'LL' ||
        row.TimeInForce !== 'DAY' ||
        row.Symbol !== order.ticker ||
        row.Side !== (order.side === 'buy' ? 'B' : 'S') ||
        number(row.OrderQty) !== order.qty ||
        number(row.Price) !== expectedPrice ||
        number(row.CumQty) !== 0 ||
        row.TriggerCondition !== '0' ||
        !['101', '201', '301'].includes(identifier(row.Status))
      )
        throw new Error('Unconfirmed Chief limit order');
      return row;
    };
    const before = await read(order.price);
    if (before.CanModify !== 'Y') throw executionError('rejected', 'Chief order cannot be changed');
    const ack = await request(ctx, 'stock/order/update', 'POST', {
      OrderNo: ref.venueOrderId,
      Qty: order.qty,
      Price: price,
      Channel: 'K',
    });
    if (orderNo(ack.OrderNo) !== ref.venueOrderId) throw new Error('Chief modify mismatch');
    return describeOrder(await read(price)).report;
  },
  status,
  async cancel(ctx, ref) {
    // 撤单请求只有单号，先核对原单所属账户。
    const { report, canCancel } = await lookup(ctx, ref);
    if (report.status !== 'open' || !canCancel) return report.status === 'canceled';
    const reply = await request(ctx, 'stock/order/cancel', 'POST', { OrderNo: ref.venueOrderId, Channel: 'K' });
    if (orderNo(reply.OrderNo) !== ref.venueOrderId) throw new Error('Chief cancel mismatch');
    return (await status(ctx, ref)).status === 'canceled';
  },
};
