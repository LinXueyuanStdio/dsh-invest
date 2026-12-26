import { identifier, json, list, number, record } from 'dsh-invest-broker';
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
async function status(ctx: BrokerContext, ref: OrderRef): Promise<Progress> {
  const rows = list(
    await request(ctx, '/orders?product=1&details=true&id=' + encodeURIComponent(identifier(ref.venueOrderId))),
  );
  const order = rows[0];
  if (rows.length !== 1 || order?.ID !== ref.venueOrderId || order.AccountType !== 4 || order.CashMargin !== 1)
    throw Error('Unknown order');
  const details = list(order.Details);
  const fills = details.filter((d) => d.RecType === 8);
  const filledQty = number(order.CumQty);
  if (fills.reduce((s, d) => s + number(d.Qty), 0) !== filledQty) throw Error('Incomplete execution details');
  const state = number(order.State);
  const result: Progress['status'] =
    state !== 5
      ? [1, 2, 3, 4].includes(state)
        ? 'open'
        : 'unknown'
      : details.some((d) => d.RecType === 6)
        ? 'canceled'
        : details.some((d) => d.RecType === 3)
          ? 'expired'
          : details.some((d) => d.RecType === 7)
            ? 'rejected'
            : filledQty === order.OrderQty && filledQty > 0
              ? 'filled'
              : 'unknown';
  return {
    status: result,
    filledQty,
    ...(filledQty ? { avgPrice: fills.reduce((s, d) => s + number(d.Qty) * number(d.Price), 0) / filledQty } : {}),
  };
}
export const driver: BrokerDriver = {
  id: 'kabu',
  identityFields: ['token'],
  label: 'kabu Station',
  currency: 'JPY',
  modes: ['testnet', 'live'],
  lotSize: 100,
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
        qty,
        availableQty: qty - number(row.HoldQty),
      };
    });
    return { cash, availableCash: cash, positions };
  },
  async place(ctx, order) {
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
        FrontOrderType: 20,
      }),
    );
  },
  status,
  async cancel(ctx, ref) {
    if ((await status(ctx, ref)).status !== 'open') return false;
    if (receipt(await request(ctx, '/cancelorder', 'PUT', { OrderId: ref.venueOrderId })) !== ref.venueOrderId)
      throw Error('Mismatched cancel');
    return (await status(ctx, ref)).status === 'canceled';
  },
};
