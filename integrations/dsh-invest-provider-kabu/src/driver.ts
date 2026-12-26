import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

function ticker(value: string) {
  if (!/^[0-9][A-Z0-9]{3}$/.test(value)) throw Error('Invalid domestic stock code');
  return value;
}
function request(ctx: BrokerContext, path: string, method = 'GET', payload?: object) {
  // 授权与已登录终端绑定，插件不能自行登录或重签令牌。
  const port = ctx.mode === 'testnet' ? 18081 : 18080;
  return json(ctx, 'http://127.0.0.1:' + port + '/kabusapi' + path, {
    method,
    headers: { 'X-API-KEY': identifier(ctx.credentials.token), 'Content-Type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
}
function receipt(value: unknown) {
  const response = record(value);
  if (response.Result !== 0) throw Error('Unconfirmed terminal request');
  return identifier(response.OrderId);
}
function orderStatus(state: number, details: Record<string, unknown>[], filled: boolean): Progress['status'] {
  if (state !== 5) return [1, 2, 3, 4].includes(state) ? 'open' : 'unknown';
  if (filled) return 'filled';
  if (details.some((d) => d.RecType === 6)) return 'canceled';
  if (details.some((d) => d.RecType === 3 || d.RecType === 7)) return 'expired';
  return 'unknown';
}

async function lookup(ctx: BrokerContext, ref: OrderRef) {
  const rows = list(
    await request(ctx, '/orders?product=1&details=true&id=' + encodeURIComponent(identifier(ref.venueOrderId))),
  );
  const order = rows[0];
  if (rows.length !== 1 || order?.ID !== ref.venueOrderId || order.AccountType !== 4 || order.CashMargin !== 1)
    throw Error('Unknown order');
  return describeOrder(order);
}

function describeOrder(order: Record<string, unknown>) {
  const details = list(order.Details);
  const qty = number(order.OrderQty);
  const filledQty = number(order.CumQty);
  let shares = 0;
  let amount = 0;
  for (const detail of details) {
    if (detail.RecType !== 8) continue;
    const size = number(detail.Qty);
    const price = number(detail.Price);
    if (!Number.isSafeInteger(size) || size <= 0 || price <= 0) throw Error('Invalid execution');
    shares += size;
    amount += size * price;
  }
  if (!Number.isSafeInteger(qty) || qty <= 0 || filledQty > qty || shares !== filledQty || !Number.isFinite(amount)) {
    throw Error('Inconsistent execution details');
  }
  const state = number(order.State);
  const progress: Progress = {
    status: orderStatus(state, details, filledQty === qty),
    filledQty,
    ...(filledQty ? { avgPrice: amount / filledQty } : {}),
  };
  // State 4 已在发送更正或撤单，仍需对账，不能再次发送撤单。
  return { progress, qty, amount, canCancel: state === 3 && filledQty < qty };
}
export const driver: BrokerDriver = {
  id: 'kabu',
  identityFields: ['token'],
  label: 'kabu Station',
  currency: 'JPY',
  modes: ['testnet', 'live'],
  lotSize: 100,
  timeInForces: ['IOC'],
  ticker,
  fields: [{ key: 'token', label: 'kabu Station API token (特定口座)', required: true, secret: true }],
  async snapshot(ctx) {
    const wallet = record(await request(ctx, '/wallet/cash'));
    const cash = number(wallet.AuKCStockAccountWallet);
    const positions = list(await request(ctx, '/positions?product=1')).map((row) => {
      if (row.AccountType !== 4) throw Error('Only specific accounts are supported');
      const qty = number(row.LeavesQty);
      return {
        ticker: ticker(identifier(row.Symbol)),
        avgPrice: number(row.Price),
        markPrice: row.CurrentPrice == null || number(row.CurrentPrice) === 0 ? undefined : number(row.CurrentPrice),
        qty,
        availableQty: qty - number(row.HoldQty),
      };
    });
    return { cash, availableCash: cash, positions };
  },
  async openOrders(ctx) {
    const orders = list(await request(ctx, '/orders?product=1&details=true'));
    return orders.flatMap((row) => {
      if (row.AccountType !== 4 || row.CashMargin !== 1) throw new Error('Unexpected account in cash orders');
      // State=5 已终止。无明细时不能推测其原因，但不再属于挂单。
      if (row.State === 5) return [];
      const { progress, qty, amount } = describeOrder(row);
      if (progress.status !== 'open' || (row.Side !== '1' && row.Side !== '2'))
        throw new Error('Invalid current order');
      const price = number(row.Price);
      return [
        {
          venueOrderId: identifier(row.ID),
          ticker: ticker(identifier(row.Symbol)),
          side: row.Side === '1' ? 'sell' : 'buy',
          qty,
          price,
          type: price === 0 ? 'market' : 'limit',
          filledQty: progress.filledQty,
          filledNotional: amount,
        },
      ];
    });
  },
  async place(ctx, order) {
    if (order.timeInForce !== undefined && order.timeInForce !== 'IOC')
      throw executionError('not-covered', 'Unsupported kabu time in force');
    const buy = order.side === 'buy';
    return receipt(
      await request(ctx, '/sendorder', 'POST', {
        Symbol: ticker(order.ticker),
        Exchange: 27,
        SecurityType: 1,
        Side: buy ? '2' : '1',
        CashMargin: 1,
        DelivType: buy ? 2 : 0,
        FundType: buy ? '02' : '  ',
        AccountType: 4,
        Qty: order.qty,
        Price: order.price,
        ExpireDay: 0,
        FrontOrderType: order.timeInForce === 'IOC' ? 27 : 20,
      }),
    );
  },
  async status(ctx, ref) {
    return (await lookup(ctx, ref)).progress;
  },
  async cancel(ctx, ref) {
    const { progress, canCancel } = await lookup(ctx, ref);
    if (!canCancel) return progress.status === 'canceled';
    if (receipt(await request(ctx, '/cancelorder', 'PUT', { OrderId: ref.venueOrderId })) !== ref.venueOrderId)
      throw Error('Mismatched cancel');
    return (await lookup(ctx, ref)).progress.status === 'canceled';
  },
};
