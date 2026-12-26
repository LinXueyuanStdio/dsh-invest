import { createHash, randomBytes, sign } from 'node:crypto';
import { identifier, json, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(value: string) {
  if (!/^[A-Z]{1,5}(?:\.[A-Z])?$/.test(value)) throw new Error('US stock symbol required');
  return value;
}

function session(ctx: BrokerContext) {
  const { token, uuid, channel, privateKey } = ctx.credentials;
  if (ctx.mode !== 'live' || !token || !channel || !privateKey || !uuid || !/^\d+$/.test(uuid)) {
    throw new Error('Missing SG production credentials');
  }
  // 只做用户编号匹配。令牌有效性由券商在每次请求时验证。
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) throw new Error('Expected a uSMART login token');
  const claims = record(parseJson(Buffer.from(parts[1], 'base64url').toString('utf8')));
  if (identifier(claims.uuid) !== uuid) throw new Error('uSMART user mismatch');
  return { token, uuid, channel, privateKey };
}

function serial(ctx: BrokerContext, clientOrderId: string) {
  const { uuid, channel } = session(ctx);
  const hash = createHash('sha256')
    .update(JSON.stringify([channel, uuid, identifier(clientOrderId)]))
    .digest();
  return requestId(hash);
}

function requestId(bytes: Buffer) {
  return String(1_000_000_000_000_000_000n + (bytes.readBigUInt64BE() % 8_000_000_000_000_000_000n));
}

async function post(ctx: BrokerContext, path: string, params: Record<string, unknown>, id = requestId(randomBytes(8))) {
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
  if (response.code !== 0) throw new Error('uSMART request failed');
  return record(response.data);
}

function orderId(raw: unknown) {
  const id = identifier(raw);
  if (!/^[1-9]\d{0,18}$/.test(id)) throw new Error('uSMART order ID missing');
  return id;
}

const orders = 'order-center-sg/open-api/';
const market = { exchangeType: 5, businessType: 'S' };

async function status(ctx: BrokerContext, ref: OrderRef): Promise<Progress> {
  const id = orderId(ref.venueOrderId);
  const expected = serial(ctx, ref.clientOrderId);
  const seen = new Set<string>();
  for (let pageNum = 1; pageNum <= 50; pageNum++) {
    const result = await post(ctx, orders + 'today-entrust', { ...market, pageNum, pageSize: 20 });
    const rows = list(result.list);
    const total = number(result.total);
    if (number(result.pageNum) !== pageNum || !Number.isSafeInteger(total) || seen.size + rows.length > total)
      throw new Error('Invalid uSMART page');
    for (const row of rows) {
      const current = orderId(row.entrustId);
      if (seen.has(current)) throw new Error('Duplicate uSMART order');
      seen.add(current);
      if (current !== id) continue;
      if (identifier(row.serialNo) !== expected || row.exchangeType !== 5 || row.moneyType !== 1 || row.flag !== '0') {
        throw new Error('uSMART order mismatch');
      }
      const state = number(row.status);
      const filledQty = number(row.businessAmount);
      const totalQty = number(row.entrustAmount);
      if (totalQty <= 0 || filledQty < 0 || filledQty > totalQty || (state === 0 && filledQty !== totalQty))
        throw new Error('Invalid uSMART fills');
      return {
        status:
          state === 0
            ? 'filled'
            : [6, 7, 61].includes(state)
              ? 'canceled'
              : [-1, 8].includes(state)
                ? 'rejected'
                : [1, 2, 3, 4, 5, 11].includes(state)
                  ? 'open'
                  : 'unknown',
        filledQty,
        avgPrice: filledQty ? number(row.businessAveragePrice) : undefined,
      };
    }
    if (seen.size === total) return { status: 'unknown', filledQty: 0 };
    if (!rows.length) break;
  }
  throw new Error('Truncated uSMART order list');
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
    if (profile.assetProp !== '0') throw new Error('uSMART US cash account required');
    const funds = await post(ctx, 'asset-center-sg/open-api/stock-asset', { exchangeType: 5 });
    const cash = number(funds.enableBalance);
    return {
      cash,
      availableCash: cash,
      equity: number(funds.asset),
      positions: list(funds.stockHoldingList).map((row) => {
        if (row.exchangeType !== 5) throw new Error('uSMART market mismatch');
        return {
          ticker: ticker(identifier(row.stockCode)),
          qty: number(row.currentAmount),
          avgPrice: number(row.costPriceAccurate),
        };
      }),
    };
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
    if ([-1, 8].includes(number(reply.status))) throw new Error('uSMART rejected order');
    return orderId(reply.entrustId);
  },
  status,
  async cancel(ctx, ref) {
    const prior = await status(ctx, ref);
    if (prior.status !== 'open') return prior.status === 'canceled';
    const reply = await post(ctx, orders + 'modify-order', {
      actionType: 0,
      entrustAmount: 0,
      entrustPrice: 0,
      entrustId: ref.venueOrderId,
    });
    if (orderId(reply.entrustId) !== ref.venueOrderId) throw new Error('uSMART cancel mismatch');
    return (await status(ctx, ref)).status === 'canceled';
  },
};
