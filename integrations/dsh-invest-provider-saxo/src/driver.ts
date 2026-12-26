import { createHash } from 'node:crypto';
import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

function numeric(value: unknown) {
  const id = identifier(value);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Expected numeric Saxo identifier');
  return id;
}

function ticker(raw: string) {
  if (number(numeric(raw)) > 2_147_483_647) throw new Error('Invalid Saxo stock UIC');
  return raw;
}

async function call(ctx: BrokerContext, path: string, method = 'GET', body?: object) {
  const base =
    ctx.mode === 'live' ? 'https://gateway.saxobank.com/openapi' : 'https://gateway.saxobank.com/sim/openapi';
  const result = record(
    await json(ctx, base + path, {
      method,
      body: JSON.stringify(body),
      headers: {
        Authorization: 'Bearer ' + identifier(ctx.credentials.accessToken),
        'Content-Type': 'application/json',
      },
    }),
  );
  if (
    method === 'POST' &&
    !result.OrderId &&
    result.ErrorInfo &&
    record(result.ErrorInfo).ErrorCode === 'OrderRejectedByBroker'
  ) {
    throw executionError('rejected', 'Saxo rejected the order.');
  }
  if (result.ErrorInfo || result.ErrorCode || (result.__next && !path.startsWith('/port/v1/orders?')))
    throw new Error('Saxo failure or incomplete response');
  return result;
}

async function account(ctx: BrokerContext) {
  const key = identifier(ctx.credentials.accountKey);
  if (!/^[a-zA-Z0-9_|=-]+$/.test(key)) throw executionError('unauthorized', 'Invalid Saxo account key');
  const row = await call(ctx, '/port/v1/accounts/' + encodeURIComponent(key));
  if (row.AccountKey !== key || row.Active !== true || row.Currency !== 'USD' || row.IsMarginTradingAllowed !== false) {
    throw new Error('Saxo requires an active USD cash account');
  }
  const params = new URLSearchParams({ AccountKey: key, ClientKey: identifier(row.ClientKey) });
  return { id: identifier(row.AccountId), key, params };
}

function rows(response: Record<string, unknown>) {
  const data = list(response.Data);
  if (response.__count != null && number(response.__count) !== data.length) throw new Error('Incomplete Saxo data');
  return data;
}

function reference(clientOrderId: string) {
  return createHash('sha256').update(clientOrderId).digest('hex').slice(0, 50);
}

async function lookup(ctx: BrokerContext, ref: OrderRef, owner: Awaited<ReturnType<typeof account>>) {
  const params = new URLSearchParams(owner.params);
  params.set('OrderId', numeric(ref.venueOrderId));
  params.set('EntryType', 'Last');
  const records = rows(await call(ctx, '/cs/v1/audit/orderactivities?' + params));
  const row = records[0];
  if (
    records.length !== 1 ||
    !row ||
    row.AccountId !== owner.id ||
    row.OrderId !== ref.venueOrderId ||
    row.AssetType !== 'Stock' ||
    (row.ExternalReference != null && row.ExternalReference !== reference(ref.clientOrderId))
  ) {
    throw new Error('Unexpected Saxo order activity');
  }
  // 只有 Confirmed 的 Cancelled 才表示已经撤销。Rejected 也可能是撤销或改单请求被拒。
  let state: Progress['status'] = 'unknown';
  if (row.Status === 'Placed' && row.SubStatus === 'Rejected') state = 'rejected';
  if (row.SubStatus === 'Confirmed') {
    switch (row.Status) {
      case 'Cancelled':
        state = 'canceled';
        break;
      case 'Expired':
        state = 'expired';
        break;
      case 'FinalFill':
        state = 'filled';
        break;
      case 'Fill':
      case 'Placed':
      case 'Changed':
      case 'Working':
        state = 'open';
        break;
    }
  }
  const initial = row.Status === 'Placed' && row.FilledAmount == null;
  const filledQty = initial ? 0 : number(row.FilledAmount);
  const progress: Progress = { status: state, filledQty, avgPrice: filledQty ? number(row.AveragePrice) : undefined };
  return { row, progress, externalReference: row.ExternalReference };
}

export const driver: BrokerDriver = {
  id: 'saxo',
  identityFields: ['accountKey'],
  label: 'Saxo',
  currency: 'USD',
  timeInForces: ['GTC'],
  modes: ['testnet', 'live'],
  ticker,
  fields: [
    { key: 'accountKey', label: 'AccountKey', secret: true, required: true },
    { key: 'accessToken', label: 'OAuth access token', secret: true, required: true },
  ],
  async snapshot(ctx) {
    const { id, params } = await account(ctx);
    const balance = await call(ctx, '/port/v1/balances?' + params);
    if (balance.Currency !== 'USD') throw new Error('Unexpected Saxo currency');
    params.set('FieldGroups', 'NetPositionBase,NetPositionView,DisplayAndFormat');
    const positions = rows(await call(ctx, '/port/v1/netpositions?' + params));
    return {
      cash: number(balance.CashBalance),
      availableCash: number(balance.CashAvailableForTrading),
      equity: number(balance.TotalValue),
      positions: positions.map((row) => {
        const base = record(row.NetPositionBase);
        if (base.AccountId !== id || base.AssetType !== 'Stock' || record(row.DisplayAndFormat).Currency !== 'USD') {
          throw new Error('Unsupported Saxo position');
        }
        const qty = number(base.Amount);
        const view = record(row.NetPositionView);
        return {
          ticker: ticker(identifier(base.Uic)),
          qty,
          availableQty: base.CanBeClosed === true ? qty : 0,
          avgPrice: number(view.AverageOpenPrice),
          markPrice: view.CurrentPrice == null ? undefined : number(view.CurrentPrice),
        };
      }),
    };
  },
  async openOrders(ctx) {
    const { id, key, params } = await account(ctx);
    params.set('Status', 'All');
    params.set('FieldGroups', 'DisplayAndFormat');
    params.set('$top', '100');
    const orders: OpenOrder[] = [];
    let total: number | undefined;
    for (let page = 0; page < 10; page++) {
      params.set('$skip', String(orders.length));
      const result = await call(ctx, '/port/v1/orders?' + params);
      const batch = list(result.Data);
      if (result.__count != null) {
        total ??= number(result.__count);
        if (total !== number(result.__count)) throw new Error('Saxo orders changed during pagination');
      }
      for (const row of batch) {
        if (
          row.AccountId !== id ||
          row.AccountKey !== key ||
          row.AssetType !== 'Stock' ||
          row.OrderAmountType !== 'Quantity' ||
          row.OpenOrderType !== 'Limit' ||
          record(row.DisplayAndFormat).Currency !== 'USD' ||
          (row.BuySell !== 'Buy' && row.BuySell !== 'Sell')
        )
          throw new Error('Unexpected Saxo open order');
        orders.push({
          venueOrderId: numeric(row.OrderId),
          ticker: ticker(identifier(row.Uic)),
          side: row.BuySell === 'Buy' ? 'buy' : 'sell',
          qty: number(row.Amount),
          price: number(row.Price),
          filledQty: row.FilledAmount == null ? 0 : number(row.FilledAmount),
        });
      }
      // 只根据已读行数翻页，不将凭据发送到响应中的 URL。
      if (!result.__next) {
        if (total != null && total !== orders.length) break;
        return orders;
      }
      if (!batch.length) break;
    }
    throw new Error('Incomplete Saxo orders');
  },
  async place(ctx, ticket) {
    const uic = Number(ticker(ticket.ticker));
    const { key, params } = await account(ctx);
    const instrument = await call(ctx, '/ref/v1/instruments/details/' + uic + '/Stock?' + params);
    if (
      instrument.Uic !== uic ||
      instrument.AssetType !== 'Stock' ||
      instrument.IsTradable !== true ||
      instrument.CurrencyCode !== 'USD' ||
      (instrument.PriceCurrency && instrument.PriceCurrency !== 'USD')
    ) {
      throw executionError('not-covered', 'Expected a tradable USD stock on Saxo');
    }
    const order = await call(ctx, '/trade/v2/orders', 'POST', {
      AccountKey: key,
      AssetType: 'Stock',
      Uic: uic,
      Amount: ticket.qty,
      OrderPrice: ticket.price,
      BuySell: ticket.side === 'buy' ? 'Buy' : 'Sell',
      OrderType: 'Limit',
      OrderDuration: { DurationType: ticket.timeInForce === 'GTC' ? 'GoodTillCancel' : 'DayOrder' },
      ExternalReference: reference(ticket.clientOrderId),
      ManualOrder: false,
    });
    return numeric(order.OrderId);
  },
  async modifyPrice(ctx, ref, ticket, price) {
    const owner = await account(ctx);
    async function current() {
      const { row, progress, externalReference } = await lookup(ctx, ref, owner);
      const duration = identifier(record(row.Duration).DurationType);
      if (
        ticket.clientOrderId !== ref.clientOrderId ||
        externalReference !== reference(ticket.clientOrderId) ||
        row.OrderRelation !== 'StandAlone' ||
        row.OrderType !== 'Limit' ||
        identifier(row.Uic) !== ticket.ticker ||
        row.BuySell !== (ticket.side === 'buy' ? 'Buy' : 'Sell') ||
        number(row.Amount) !== ticket.qty ||
        !['DayOrder', 'GoodTillCancel'].includes(duration) ||
        !Number.isSafeInteger(progress.filledQty) ||
        progress.filledQty < 0 ||
        progress.filledQty > ticket.qty
      )
        throw new Error('Mismatched Saxo order');
      return { duration, progress, price: number(row.Price) };
    }
    const before = await current();
    if (before.progress.status !== 'open' || before.price !== ticket.price || before.progress.filledQty >= ticket.qty)
      throw executionError('rejected', 'Saxo order changed or no longer working.');
    const reply = await call(ctx, '/trade/v2/orders', 'PATCH', {
      AccountKey: owner.key,
      OrderId: ref.venueOrderId,
      OrderType: 'Limit',
      AssetType: 'Stock',
      Amount: ticket.qty,
      OrderPrice: price,
      OrderDuration: { DurationType: before.duration },
    });
    if (
      reply.OrderId !== ref.venueOrderId ||
      (reply.ExternalReference != null && reply.ExternalReference !== reference(ticket.clientOrderId)) ||
      (reply.Orders != null && list(reply.Orders).length)
    )
      throw new Error('Unconfirmed Saxo amendment');
    const after = await current();
    if (
      after.price !== price ||
      after.duration !== before.duration ||
      (after.progress.status === 'filled') !== (after.progress.filledQty === ticket.qty) ||
      after.progress.filledQty < before.progress.filledQty ||
      !['open', 'filled'].includes(after.progress.status)
    )
      throw new Error('Unverified Saxo amendment');
    return after.progress;
  },
  async status(ctx, ref) {
    return (await lookup(ctx, ref, await account(ctx))).progress;
  },
  async cancel(ctx, ref) {
    const owner = await account(ctx);
    const { progress, externalReference } = await lookup(ctx, ref, owner);
    if (progress.status !== 'open') return progress.status === 'canceled';
    if (externalReference == null) throw new Error('Missing Saxo order reference');
    const params = new URLSearchParams({ AccountKey: owner.key });
    const canceled = list((await call(ctx, '/trade/v2/orders/' + ref.venueOrderId + '?' + params, 'DELETE')).Orders);
    if (canceled.length !== 1 || canceled[0]?.OrderId !== ref.venueOrderId || canceled[0].ErrorInfo) return false;
    return (await lookup(ctx, ref, owner)).progress.status === 'canceled';
  },
};
