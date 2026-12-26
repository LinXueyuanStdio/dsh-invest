import { createHash } from 'node:crypto';
import { identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(symbol: string) {
  if (!/^[A-Z]{1,5}$/.test(symbol)) throw new Error('Invalid TradeStation stock');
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
  if (response.Error || (response.Errors != null && list(response.Errors).length) || response.NextToken) {
    throw new Error('TradeStation error or incomplete response');
  }
  return response;
}

function account(ctx: BrokerContext) {
  const id = identifier(ctx.credentials.accountId);
  if (!/^[A-Za-z0-9]+$/.test(id)) throw new Error('Unexpected TradeStation account ID');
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
const states = new Map<string, Progress['status']>([
  ['ACK', 'open'],
  ['DON', 'open'],
  ['DIS', 'open'],
  ['PLA', 'open'],
  ['OPN', 'open'],
  ['UCN', 'open'],
  ['FPR', 'open'],
  ['FLP', 'canceled'],
  ['FLL', 'filled'],
  ['CAN', 'canceled'],
  ['TSC', 'canceled'],
  ['OUT', 'canceled'],
  ['EXP', 'expired'],
  ['REJ', 'rejected'],
]);

async function status(ctx: BrokerContext, ref: OrderRef, beforeCancel = false): Promise<Progress> {
  const id = account(ctx);
  const row = single((await call(ctx, '/brokerage/accounts/' + id + '/orders/' + orderId(ref.venueOrderId))).Orders);
  const leg = single(row.Legs);
  if (
    row.AccountID !== id ||
    row.OrderID !== ref.venueOrderId ||
    row.OrderType !== 'Limit' ||
    row.Currency !== 'USD' ||
    leg.AssetType !== 'STOCK' ||
    row.Duration !== 'DAY'
  )
    throw new Error('Unexpected TradeStation order');
  const filledQty = number(leg.ExecQuantity);
  return {
    status: beforeCancel && row.Status === 'UCN' ? 'unknown' : (states.get(identifier(row.Status)) ?? 'unknown'),
    filledQty,
    avgPrice: filledQty > 0 ? number(row.FilledPrice) : undefined,
  };
}

export const driver: BrokerDriver = {
  id: 'tradestation',
  label: 'TradeStation',
  currency: 'USD',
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
        };
      }),
    };
  },
  async place(ctx, ticket) {
    const id = await verify(ctx);
    const response = await call(ctx, '/orderexecution/orders', 'POST', {
      AccountID: id,
      Symbol: ticker(ticket.ticker),
      TradeAction: ticket.side.toUpperCase(),
      Quantity: String(ticket.qty),
      LimitPrice: String(ticket.price),
      OrderType: 'Limit',
      TimeInForce: { Duration: 'DAY' },
      Route: 'Intelligent',
      OrderConfirmID: createHash('sha256')
        .update(JSON.stringify([id, ticket.clientOrderId]))
        .digest('hex')
        .slice(0, 22),
    });
    return orderId(single(response.Orders).OrderID);
  },
  status,
  async cancel(ctx, ref) {
    // DELETE 的路径不含账户号，先通过账户下的单号查询确认归属。
    const current = await status(ctx, ref, true);
    if (current.status !== 'open') return current.status === 'canceled';
    const answer = await call(ctx, '/orderexecution/orders/' + ref.venueOrderId, 'DELETE');
    if (answer.OrderID !== ref.venueOrderId) return false;
    return (await status(ctx, ref)).status === 'canceled';
  },
};
