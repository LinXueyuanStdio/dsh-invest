import { createHash } from 'node:crypto';
import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(symbol: string) {
  if (!/^[A-Z]{1,5}$/.test(symbol)) throw executionError('not-covered', 'Invalid TradeStation stock');
  return symbol;
}

async function call(ctx: BrokerContext, path: string, method = 'GET', body?: object) {
  const base = ctx.mode === 'live' ? 'https://api.tradestation.com/v3' : 'https://sim-api.tradestation.com/v3';
  const token = identifier(ctx.credentials.accessToken);
  const response = record(
    await json(ctx, base + path, {
      method,
      body: JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    }),
  );
  const errors = response.Errors == null ? [] : list(response.Errors);
  // 混合成功与失败时无法确定单个委托的结果，仅识别明确的单笔失败。
  if (
    method === 'POST' &&
    errors.length === 1 &&
    errors[0]?.Error === 'FAILED' &&
    (response.Orders == null || !list(response.Orders).length)
  ) {
    throw executionError('rejected', 'TradeStation rejected the order.');
  }
  if (response.Error || errors.length || (response.NextToken && !path.includes('/orders?'))) {
    throw new Error('TradeStation error or incomplete response');
  }
  return response;
}

function account(ctx: BrokerContext) {
  const id = identifier(ctx.credentials.accountId);
  if (!/^[A-Za-z0-9]+$/.test(id)) throw executionError('unauthorized', 'Unexpected TradeStation account ID');
  return id;
}

async function verify(ctx: BrokerContext) {
  const id = account(ctx);
  const matches = list((await call(ctx, '/brokerage/accounts')).Accounts).filter((row) => row.AccountID === id);
  const row = matches[0];
  if (matches.length !== 1 || row?.AccountType !== 'Cash' || row.Status !== 'Active' || row.Currency !== 'USD') {
    throw new Error('TradeStation requires an active USD cash account');
  }
  return id;
}

function single(value: unknown) {
  const rows = list(value);
  if (rows.length !== 1 || !rows[0] || rows[0].Error) throw new Error('Expected one TradeStation result');
  return rows[0];
}

function orderId(value: unknown) {
  const id = identifier(value);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid TradeStation order');
  return id;
}

// FLP 表示部分成交后剩余委托已退出，FPR 才仍在排队。
function orderStatusOf(raw: unknown): Progress['status'] {
  switch (raw) {
    case 'ACK':
    case 'DON':
    case 'DIS':
    case 'PLA':
    case 'OPN':
    case 'UCN':
    case 'FPR':
      return 'open';
    case 'FLP':
    case 'CAN':
    case 'TSC':
    case 'OUT':
      return 'canceled';
    case 'FLL':
      return 'filled';
    case 'EXP':
      return 'expired';
    case 'REJ':
      return 'rejected';
    default:
      return 'unknown';
  }
}

async function lookup(ctx: BrokerContext, ref: OrderRef) {
  const id = account(ctx);
  const row = single((await call(ctx, '/brokerage/accounts/' + id + '/orders/' + orderId(ref.venueOrderId))).Orders);
  const leg = single(row.Legs);
  if (
    row.AccountID !== id ||
    row.OrderID !== ref.venueOrderId ||
    row.OrderType !== 'Limit' ||
    row.Currency !== 'USD' ||
    leg.AssetType !== 'STOCK' ||
    !['DAY', 'GTC', 'IOC', 'FOK'].includes(identifier(row.Duration))
  )
    throw new Error('Unexpected TradeStation order');
  const filledQty = number(leg.ExecQuantity);
  const progress: Progress = {
    status: orderStatusOf(row.Status),
    filledQty,
    avgPrice: filledQty > 0 ? number(row.FilledPrice) : undefined,
  };
  return { progress, pendingCancel: row.Status === 'UCN' };
}

export const driver: BrokerDriver = {
  id: 'tradestation',
  label: 'TradeStation',
  currency: 'USD',
  timeInForces: ['GTC', 'IOC', 'FOK'],
  modes: ['testnet', 'live'],
  ticker,
  fields: [
    { key: 'accountId', label: 'Account ID', secret: true, required: true },
    { key: 'accessToken', label: 'OAuth access token', secret: true, required: true },
  ],
  async snapshot(ctx) {
    const id = await verify(ctx);
    const base = '/brokerage/accounts/' + id;
    const balance = single((await call(ctx, base + '/balances')).Balances);
    if (balance.AccountID !== id || balance.AccountType !== 'Cash') throw new Error('Unexpected TradeStation balance');
    const positions = list((await call(ctx, base + '/positions')).Positions);
    return {
      cash: number(balance.CashBalance),
      availableCash: number(balance.BuyingPower),
      equity: number(balance.Equity),
      positions: positions.map((row) => {
        if (row.AccountID !== id || row.AssetType !== 'STOCK' || row.LongShort !== 'Long') {
          throw new Error('Unsupported TradeStation position');
        }
        return {
          ticker: ticker(identifier(row.Symbol)),
          qty: number(row.Quantity),
          avgPrice: number(row.AveragePrice),
          markPrice: row.Last == null ? undefined : number(row.Last),
        };
      }),
    };
  },
  async openOrders(ctx) {
    const id = account(ctx);
    const query = new URLSearchParams({ status: 'Open', pageSize: '600' });
    const orders: OpenOrder[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < 10; page++) {
      const result = await call(ctx, '/brokerage/accounts/' + id + '/orders?' + query);
      for (const row of list(result.Orders)) {
        const leg = single(row.Legs);
        if (
          row.AccountID !== id ||
          row.Currency !== 'USD' ||
          row.OrderType !== 'Limit' ||
          leg.AssetType !== 'STOCK' ||
          (leg.BuyOrSell !== 'Buy' && leg.BuyOrSell !== 'Sell') ||
          orderStatusOf(row.Status) !== 'open'
        )
          throw new Error('Unexpected TradeStation open order');
        const filledQty = number(leg.ExecQuantity);
        const qty = number(leg.QuantityOrdered);
        if (leg.QuantityRemaining != null && number(leg.QuantityRemaining) + filledQty !== qty)
          throw new Error('Inconsistent TradeStation quantity');
        orders.push({
          venueOrderId: orderId(row.OrderID),
          ticker: ticker(identifier(leg.Symbol)),
          side: leg.BuyOrSell === 'Buy' ? 'buy' : 'sell',
          qty,
          price: number(row.LimitPrice),
          filledQty,
          filledNotional: filledQty ? filledQty * number(row.FilledPrice) : 0,
        });
      }
      if (result.NextToken == null || result.NextToken === '') return orders;
      const token = identifier(result.NextToken);
      if (seen.has(token)) break;
      seen.add(token);
      query.set('nextToken', token);
    }
    throw new Error('Incomplete TradeStation open orders');
  },
  async place(ctx, ticket, preflight) {
    const id = preflight?.context === ctx ? account(ctx) : await verify(ctx);
    const response = await call(ctx, '/orderexecution/orders', 'POST', {
      AccountID: id,
      Symbol: ticker(ticket.ticker),
      TradeAction: ticket.side.toUpperCase(),
      Quantity: String(ticket.qty),
      LimitPrice: String(ticket.price),
      OrderType: 'Limit',
      TimeInForce: { Duration: ticket.timeInForce ?? 'DAY' },
      Route: 'Intelligent',
      OrderConfirmID: createHash('sha256')
        .update(JSON.stringify([id, ticket.clientOrderId]))
        .digest('hex')
        .slice(0, 22),
    });
    return orderId(single(response.Orders).OrderID);
  },
  async status(ctx, ref) {
    return (await lookup(ctx, ref)).progress;
  },
  async cancel(ctx, ref) {
    // DELETE 的路径不含账户号，先通过账户下的单号查询确认归属。
    const { progress, pendingCancel } = await lookup(ctx, ref);
    if (pendingCancel || progress.status !== 'open') return progress.status === 'canceled';
    const answer = await call(ctx, '/orderexecution/orders/' + ref.venueOrderId, 'DELETE');
    if (answer.OrderID !== ref.venueOrderId) return false;
    return (await lookup(ctx, ref)).progress.status === 'canceled';
  },
};
