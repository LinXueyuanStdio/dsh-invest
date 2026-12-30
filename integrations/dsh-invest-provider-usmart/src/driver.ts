import { createHash, randomInt, sign } from 'node:crypto';
import { executionError, identifier, json, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

const orders = 'order-center-sg/open-api/';
const market = { exchangeType: 5, businessType: 'S' };

function ticker(value: string) {
  if (!/^[A-Z]{1,5}(?:\.[A-Z])?$/.test(value)) throw executionError('not-covered', 'US stock symbol required');
  return value;
}

function session(ctx: BrokerContext) {
  const { token, uuid, channel, privateKey } = ctx.credentials;
  if (ctx.mode !== 'live' || !token || !channel || !privateKey || !uuid || !/^\d+$/.test(uuid)) {
    throw executionError('unauthorized', 'Missing SG production credentials');
  }
  // 只做用户编号匹配。令牌有效性由券商在每次请求时验证。
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) throw executionError('unauthorized', 'Expected a uSMART login token');
  const claims = record(parseJson(Buffer.from(parts[1], 'base64url').toString('utf8')));
  if (identifier(claims.uuid) !== uuid) throw executionError('unauthorized', 'uSMART user mismatch');
  return { token, uuid, channel, privateKey };
}

function serial(ctx: BrokerContext, clientOrderId: string) {
  const { uuid, channel } = session(ctx);
  const hash = createHash('sha256')
    .update(JSON.stringify([channel, uuid, identifier(clientOrderId)]))
    .digest();
  // 订单流水号需兼容在途订单，查询与撤单都依赖相同映射。
  return String(1_000_000_000_000_000_000n + (hash.readBigUInt64BE() % 8_000_000_000_000_000_000n));
}

function randomRequestId() {
  // randomInt 的单次范围须小于 2 ** 48，分两段均匀抽取 19 位十进制数。
  return String(randomInt(1_000_000_000, 9_000_000_000)) + String(randomInt(1_000_000_000)).padStart(9, '0');
}

async function post(ctx: BrokerContext, path: string, params: Record<string, unknown>, id = randomRequestId()) {
  const { token, channel, privateKey } = session(ctx);
  const body = JSON.stringify(params);
  // 新加坡官方 Python 示例 post_with_sign_by_trade 对实际发送的 JSON 签名，交易用标准 Base64。
  const signature = sign('RSA-MD5', Buffer.from(body), privateKey).toString('base64');
  const response = record(
    await json(ctx, 'https://open-jy.yxzq.com/' + path, {
      method: 'POST',
      body,
      headers: {
        Authorization: token,
        'Content-Type': 'application/json; charset=utf-8',
        'X-Lang': '1',
        'X-Dt': 't3',
        'X-Type': '1',
        'X-Channel': channel,
        'X-Time': String(Math.floor(ctx.now() / 1000)),
        'X-Request-Id': id,
        'X-Sign': signature,
      },
    }),
  );
  if (response.code === 300101) throw executionError('unauthorized', 'uSMART token invalid');
  if (response.code !== 0) throw new Error('uSMART request failed');
  return record(response.data);
}

function orderId(raw: unknown) {
  const id = identifier(raw);
  if (!/^[1-9]\d{0,18}$/.test(id)) throw new Error('uSMART order ID missing');
  return id;
}

function orderState(code: number): Progress['status'] {
  if (code === 0) return 'filled';
  if ([6, 7, 61].includes(code)) return 'canceled';
  if (code === -1 || code === 8) return 'rejected';
  if ([1, 2, 3, 4, 5, 11].includes(code)) return 'open';
  return 'unknown';
}

async function todayOrder(ctx: BrokerContext, ref: OrderRef) {
  const id = orderId(ref.venueOrderId);
  const expected = serial(ctx, ref.clientOrderId);
  for await (const row of todayOrders(ctx)) {
    if (orderId(row.entrustId) !== id) continue;
    if (identifier(row.serialNo) !== expected) throw new Error('uSMART order mismatch');
    checkMarket(row);
    return row;
  }
  return undefined;
}

function checkMarket(row: Record<string, unknown>) {
  if (row.exchangeType !== 5 || row.moneyType !== 1 || row.flag !== '0') throw new Error('Unexpected uSMART order');
}

async function* todayOrders(ctx: BrokerContext) {
  const seen = new Set<string>();
  let expectedTotal: number | undefined;
  for (let pageNum = 1; pageNum <= 50; pageNum++) {
    const result = await post(ctx, orders + 'today-entrust', { ...market, pageNum, pageSize: 20 });
    const rows = list(result.list);
    const total = number(result.total);
    expectedTotal ??= total;
    if (
      total !== expectedTotal ||
      number(result.pageNum) !== pageNum ||
      !Number.isSafeInteger(total) ||
      seen.size + rows.length > total
    )
      throw new Error('Invalid uSMART page');
    for (const row of rows) {
      const current = orderId(row.entrustId);
      if (seen.has(current)) throw new Error('Duplicate uSMART order');
      seen.add(current);
      yield row;
    }
    if (seen.size === total) return;
    if (!rows.length) break;
  }
  throw new Error('Truncated uSMART order list');
}

function orderReport(row: Record<string, unknown> | undefined): Progress {
  if (!row) return { status: 'unknown', filledQty: 0 };
  const status = orderState(number(row.status));
  const filledQty = number(row.businessAmount);
  const total = number(row.entrustAmount);
  if (total <= 0 || filledQty < 0 || filledQty > total || (status === 'filled' && filledQty !== total))
    throw executionError('unknown', 'Invalid uSMART fills');
  return { status, filledQty, avgPrice: filledQty ? number(row.businessAveragePrice) : undefined };
}

export const driver: BrokerDriver = {
  id: 'usmart',
  identityFields: ['uuid', 'channel'],
  label: 'uSMART Singapore',
  currency: 'USD',
  modes: ['live'],
  priceStep: 0.01,
  fields: [
    { key: 'channel', label: 'X-Channel', secret: false, required: true },
    { key: 'uuid', label: 'User UUID', secret: true, required: true },
    { key: 'token', label: 'Trading session token', secret: true, required: true },
    { key: 'privateKey', label: 'Channel RSA private key (PEM)', secret: true, required: true, multiline: true },
  ],
  ticker,
  async snapshot(ctx) {
    const profile = await post(ctx, 'user-server-sg/open-api/get-user-info-with-market-for-stock/v1', {
      marketType: 5,
    });
    if (profile.assetProp !== '0') throw executionError('not-covered', 'uSMART US cash account required');
    const funds = await post(ctx, 'asset-center-sg/open-api/stock-asset', { exchangeType: 5 });
    const cash = number(funds.enableBalance);
    return {
      cash,
      availableCash: cash,
      frozenCash: funds.frozenBalance == null ? undefined : number(funds.frozenBalance),
      equity: number(funds.asset),
      positions: list(funds.stockHoldingList).map((row) => {
        if (row.exchangeType !== 5) throw new Error('uSMART market mismatch');
        return {
          ticker: ticker(identifier(row.stockCode)),
          qty: number(row.currentAmount),
          avgPrice: number(row.costPriceAccurate),
          markPrice: row.lastPrice == null || number(row.lastPrice) === 0 ? undefined : number(row.lastPrice),
          availableQty: row.enableAmount == null ? undefined : number(row.enableAmount),
        };
      }),
    };
  },
  async openOrders(ctx) {
    const active: OpenOrder[] = [];
    for await (const row of todayOrders(ctx)) {
      const report = orderReport(row);
      if (report.status === 'unknown') throw new Error('Unknown uSMART status');
      if (report.status !== 'open') continue;
      checkMarket(row);
      if ((row.entrustType !== 0 && row.entrustType !== 1) || row.entrustProp !== '0')
        throw new Error('Unsupported uSMART order');
      active.push({
        venueOrderId: orderId(row.entrustId),
        ticker: ticker(identifier(row.stockCode)),
        type: 'limit',
        side: row.entrustType === 0 ? 'buy' : 'sell',
        qty: number(row.entrustAmount),
        price: number(row.entrustPrice),
        filledQty: report.filledQty,
        filledNotional: report.filledQty * (report.avgPrice ?? 0),
      });
    }
    return active;
  },
  async place(ctx, order) {
    const serialNo = serial(ctx, order.clientOrderId);
    const reply = await post(
      ctx,
      orders + 'entrust-order',
      {
        ...market,
        serialNo,
        stockCode: ticker(order.ticker),
        entrustAmount: order.qty,
        entrustPrice: order.price,
        entrustType: order.side === 'buy' ? 0 : 1,
        entrustProp: '0',
        sessionType: 0,
        forceEntrustFlag: false,
      },
      serialNo,
    );
    if (orderState(number(reply.status)) === 'rejected') throw executionError('rejected', 'uSMART rejected order');
    return orderId(reply.entrustId);
  },
  async modifyPrice(ctx, ref, order, price) {
    // 只改尚未成交的常规限价单，避免将剩余量误作委托总量。
    const verify = async (expectedPrice: number) => {
      const row = await todayOrder(ctx, ref);
      if (
        !row ||
        row.entrustProp !== '0' ||
        row.stockCode !== order.ticker ||
        row.entrustType !== (order.side === 'buy' ? 0 : 1) ||
        (row.sessionType !== undefined && row.sessionType !== 0) ||
        number(row.entrustPrice) !== expectedPrice ||
        number(row.entrustAmount) !== order.qty ||
        number(row.status) !== 2 ||
        number(row.businessAmount) !== 0
      )
        throw new Error('Unconfirmed uSMART limit order');
      return orderReport(row);
    };
    await verify(order.price);
    const reply = await post(ctx, orders + 'modify-order', {
      actionType: 1,
      entrustAmount: order.qty,
      entrustPrice: price,
      entrustId: ref.venueOrderId,
      forceEntrustFlag: false,
    });
    if (orderId(reply.entrustId) !== ref.venueOrderId) throw new Error('uSMART modify mismatch');
    return verify(price);
  },
  async status(ctx, ref) {
    return orderReport(await todayOrder(ctx, ref));
  },
  async cancel(ctx, ref) {
    const row = await todayOrder(ctx, ref);
    const report = orderReport(row);
    if (!row || report.status !== 'open') return report.status === 'canceled';
    // 等待撤单、等待改单时，不能再次发起修改请求。
    if ([4, 5].includes(number(row.status)) || report.filledQty === number(row.entrustAmount)) return false;
    const reply = await post(ctx, orders + 'modify-order', {
      actionType: 0,
      entrustAmount: 0,
      entrustPrice: 0,
      entrustId: ref.venueOrderId,
    });
    if (orderId(reply.entrustId) !== ref.venueOrderId) throw new Error('uSMART cancel mismatch');
    return orderReport(await todayOrder(ctx, ref)).status === 'canceled';
  },
};
