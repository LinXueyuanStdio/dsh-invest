import { createHash } from 'node:crypto';
import { executionError, identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress } from 'dsh-invest-broker';

const gateway = 'https://localhost:5000/v1/api';

function numeric(value: unknown) {
  const id = identifier(value);
  // IBKR 用 -1 表示批量撤单。
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid IBKR ID');
  return id;
}

function ticker(raw: string) {
  if (!Number.isSafeInteger(number(numeric(raw)))) throw new Error('Expected an IBKR conid');
  return raw;
}

async function call(ctx: BrokerContext, path: string, method = 'GET', body?: object) {
  return json(ctx, gateway + path, {
    method,
    body: JSON.stringify(body),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  });
}

async function session(ctx: BrokerContext) {
  const id = identifier(ctx.credentials.accountId);
  if (!/^[A-Z0-9]+$/.test(id)) throw executionError('unauthorized', 'Invalid IBKR account ID');
  const auth = record(await call(ctx, '/iserver/auth/status', 'POST'));
  if (auth.authenticated !== true || auth.competing !== false || auth.connected !== true || auth.fail) {
    throw executionError('unauthorized', 'Log in to the local IBKR Client Portal Gateway');
  }
  const result = record(await call(ctx, '/iserver/accounts'));
  if (
    result.isPaper !== (ctx.mode === 'testnet') ||
    result.selectedAccount !== id ||
    !Array.isArray(result.accounts) ||
    !result.accounts.includes(id)
  ) {
    throw executionError('unauthorized', 'Unexpected IBKR environment or selected account');
  }
  const props = record(record(result.acctProps)[id]);
  if (props.hasChildAccounts !== false || props.allowCustomerTime !== false) {
    throw executionError('not-covered', 'Unsupported IBKR account structure');
  }
  return id;
}

async function portfolio(ctx: BrokerContext) {
  const id = await session(ctx);
  const matches = list(await call(ctx, '/portfolio/accounts')).filter((row) => row.accountId === id);
  const row = matches[0];
  if (
    matches.length !== 1 ||
    row?.currency !== 'USD' ||
    row.tradingType !== 'CASH' ||
    row.clearingStatus !== 'O' ||
    row.brokerageAccess !== true ||
    row.noClientTrading !== false
  )
    throw new Error('Expected an open USD cash account');
  return id;
}

function orderStatusOf(raw: unknown): Progress['status'] {
  switch (raw) {
    case 'PendingSubmit':
    case 'PreSubmitted':
    case 'Submitted':
    case 'PendingCancel':
    case 'PreCancelled':
      return 'open';
    case 'Filled':
      return 'filled';
    case 'Cancelled':
      return 'canceled';
    default:
      return 'unknown';
  }
}

function reference(clientOrderId: string) {
  return createHash('sha256').update(clientOrderId).digest('hex').slice(0, 32);
}

async function lookup(ctx: BrokerContext, id: string, ref: OrderRef) {
  const order = record(await call(ctx, '/iserver/account/order/status/' + numeric(ref.venueOrderId)));
  if (
    order.account !== id ||
    numeric(order.order_id) !== ref.venueOrderId ||
    order.sec_type !== 'STK' ||
    order.currency !== 'USD' ||
    (order.tif !== 'DAY' && order.tif !== 'GTC') ||
    !['LIMIT', 'LMT'].includes(identifier(order.order_type))
  ) {
    throw new Error('Unexpected IBKR order');
  }
  const filledQty = number(order.cum_fill);
  const status = identifier(order.order_status);
  const progress: Progress = {
    status: orderStatusOf(status),
    filledQty,
    avgPrice: filledQty ? number(order.average_price) : undefined,
  };
  return { progress, pendingCancel: status === 'PendingCancel' || status === 'PreCancelled' };
}

export const driver: BrokerDriver = {
  id: 'ibkr',
  label: 'IBKR',
  currency: 'USD',
  timeInForces: ['GTC'],
  modes: ['testnet', 'live'],
  ticker,
  fields: [{ key: 'accountId', label: 'Account ID', secret: true, required: true }],
  async snapshot(ctx) {
    const id = await portfolio(ctx);
    const ledger = record(await call(ctx, '/portfolio/' + id + '/ledger'));
    const usd = record(ledger.USD);
    const base = record(ledger.BASE);
    if (
      usd.acctcode !== id ||
      usd.currency !== 'USD' ||
      base.acctcode !== id ||
      base.currency !== 'BASE' ||
      Object.keys(ledger).some((k) => !['BASE', 'USD'].includes(k))
    )
      throw new Error('Expected a USD-only IBKR ledger');
    const positions = list(await call(ctx, '/portfolio2/' + id + '/positions'));
    if (positions.length === 0 && number(usd.stockmarketvalue) !== 0) throw new Error('Missing IBKR positions');
    return {
      cash: number(usd.cashbalance),
      availableCash: number(usd.settledcash),
      equity: number(base.netliquidationvalue),
      positions: positions.map((row) => {
        if (row.secType !== 'STK' || row.currency !== 'USD' || (row.acctId && row.acctId !== id)) {
          throw new Error('Unsupported IBKR position');
        }
        const mark = row.marketPrice ?? row.mktPrice;
        return {
          ticker: ticker(identifier(row.conid)),
          qty: number(row.position),
          avgPrice: number(row.avgPrice),
          markPrice: mark == null ? undefined : number(mark),
        };
      }),
    };
  },
  async openOrders(ctx) {
    const id = await session(ctx);
    const active = record(await call(ctx, '/iserver/account/orders?accountId=' + id));
    const rows = list(active.orders);
    // force=true 返回的空数组是清理缓存的应答。只读完整快照，达到上限时无法证明完整。
    if (active.snapshot !== true || active.error || rows.length >= 1000)
      throw new Error('Incomplete IBKR order snapshot');
    const orders: OpenOrder[] = [];
    for (const row of rows) {
      const state = orderStatusOf(row.status);
      if (row.acct !== id || (row.account != null && row.account !== id) || state === 'unknown')
        throw new Error('Unexpected IBKR order state or account');
      if (state !== 'open') continue;
      const kind = identifier(row.orderType ?? row.origOrderType).toUpperCase();
      if (
        row.cashCcy !== 'USD' ||
        row.secType !== 'STK' ||
        !['LIMIT', 'LMT'].includes(kind) ||
        (row.side !== 'BUY' && row.side !== 'SELL')
      )
        throw new Error('Unsupported IBKR open order');
      const filledQty = number(row.filledQuantity);
      const qty = filledQty + number(row.remainingQuantity);
      if (row.totalSize != null && number(row.totalSize) !== qty) throw new Error('Inconsistent IBKR quantities');
      orders.push({
        venueOrderId: numeric(row.orderId),
        ticker: ticker(identifier(row.conid)),
        side: row.side === 'BUY' ? 'buy' : 'sell',
        qty,
        price: number(row.price),
        filledQty,
        filledNotional: filledQty ? filledQty * number(row.avgPrice) : 0,
      });
    }
    return orders;
  },
  async place(ctx, ticket) {
    const conid = Number(ticker(ticket.ticker));
    // 账户类型和持仓已由当次快照核对，发单前重读当前登录环境，不自动切换账户。
    const id = await session(ctx);
    const contract = record(await call(ctx, '/iserver/contract/' + conid + '/info'));
    if (
      (contract.con_id ?? contract.conid) !== conid ||
      (contract.instrument_type ?? contract.secType) !== 'STK' ||
      contract.currency !== 'USD' ||
      contract.smart_available !== true
    )
      throw executionError('not-covered', 'Expected IBKR SMART USD stock');
    const orders = list(
      await call(ctx, '/iserver/account/' + id + '/orders', 'POST', {
        orders: [
          {
            acctId: id,
            conid,
            conidex: conid + '@SMART',
            side: ticket.side.toUpperCase(),
            orderType: 'LMT',
            tif: ticket.timeInForce ?? 'DAY',
            quantity: ticket.qty,
            price: ticket.price,
            outsideRTH: false,
            cOID: reference(ticket.clientOrderId),
          },
        ],
      }),
    );
    const order = orders[0];
    if (orders.length !== 1 || !order || order.id || order.error || order.message || !order.order_status) {
      throw new Error('IBKR order requires review');
    }
    return numeric(order.order_id);
  },
  async status(ctx, ref) {
    return (await lookup(ctx, await session(ctx), ref)).progress;
  },
  async cancel(ctx, ref) {
    const id = await session(ctx);
    const { progress, pendingCancel } = await lookup(ctx, id, ref);
    if (pendingCancel || progress.status !== 'open') return progress.status === 'canceled';
    // 单笔查询的 request_id 并非 cOID。用当前活动委托回显的 order_ref 再核对一次客户单号。
    const active = record(await call(ctx, '/iserver/account/orders?accountId=' + id));
    const matches = list(active.orders).filter((row) => identifier(row.orderId) === ref.venueOrderId);
    const row = matches[0];
    if (
      active.snapshot !== true ||
      matches.length !== 1 ||
      !row ||
      row.account !== id ||
      (row.acct != null && row.acct !== id) ||
      row.order_ref !== reference(ref.clientOrderId) ||
      !['Submitted', 'PreSubmitted', 'PendingSubmit'].includes(identifier(row.status))
    )
      return false;
    const result = record(await call(ctx, '/iserver/account/' + id + '/order/' + ref.venueOrderId, 'DELETE'));
    if (
      result.error ||
      numeric(result.order_id) !== ref.venueOrderId ||
      (result.account !== null && result.account !== id)
    )
      return false;
    return (await lookup(ctx, id, ref)).progress.status === 'canceled';
  },
};
