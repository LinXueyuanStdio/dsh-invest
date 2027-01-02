import type { OrderIntent, OrderStatusView, RestingOrder, TradingAccount } from 'dsh-invest';
import type { Broker, BrokerDriver, OpenOrder, OrderRef, Progress, Ticket } from './driver.ts';
import { identifier } from './data.ts';
import { executionError } from './execution-error.ts';

export function stockTicker(driver: Broker, ticker: string) {
  try {
    return identifier(driver.ticker(ticker));
  } catch {
    throw executionError('not-covered', 'Unsupported broker instrument.');
  }
}

function orderId(value: string) {
  try {
    return identifier(value);
  } catch {
    throw executionError('rejected', 'Missing client order ID.');
  }
}

export function orderRef(clientOrderId: string, venueOrderId?: string): OrderRef {
  if (!venueOrderId || venueOrderId.trim() !== venueOrderId) {
    throw executionError('unknown', 'Missing broker order ID. Check the order before retrying.');
  }
  return { clientOrderId: orderId(clientOrderId), venueOrderId };
}

export function ticket(driver: BrokerDriver, intent: OrderIntent, account: TradingAccount): Ticket {
  const { instrument, side, qty, clientOrderId } = intent;
  const market = intent.type === 'market';
  const price = market ? intent.referencePrice : intent.limitPrice;
  const requestedTif = intent.timeInForce;
  // 券商驱动只声明 GTC/IOC/FOK；GTD 等其它时效不能传给驱动或静默降级。
  if (requestedTif !== undefined && requestedTif !== 'DAY'
    && requestedTif !== 'GTC' && requestedTif !== 'IOC' && requestedTif !== 'FOK') {
    throw executionError('rejected', 'Expected a supported order for this cash account.');
  }
  const timeInForce = requestedTif === undefined || requestedTif === 'DAY' ? undefined : requestedTif;
  if (
    (market ? !driver.marketOrders || intent.timeInForce !== undefined : intent.type !== 'limit') ||
    intent.accountId !== account.id ||
    instrument.venue !== driver.id ||
    (instrument.market ?? 'stock') !== 'stock' ||
    !['buy', 'sell'].includes(side) ||
    intent.orderClass ||
    intent.takeProfit ||
    intent.stopLoss ||
    (intent.stopKind !== undefined && (intent.stopKind !== 'stop' || intent.stopPrice === undefined)) ||
    (intent.stopPrice !== undefined && (!driver.stopOrders || timeInForce !== undefined)) ||
    intent.trailingStop ||
    intent.postOnly ||
    intent.reduceOnly ||
    (intent.leverage ?? 1) !== 1 ||
    intent.session !== undefined ||
    (timeInForce !== undefined && !driver.timeInForces?.includes(timeInForce)) ||
    intent.notional !== undefined ||
    !Number.isSafeInteger(qty) ||
    qty <= 0 ||
    qty % (driver.lotSize ?? 1) !== 0 ||
    !Number.isFinite(price) ||
    !(price > 0) ||
    !Number.isFinite(qty * price)
  ) {
    throw executionError('rejected', 'Expected a supported order for this cash account.');
  }
  if (!market) validatePrice(driver, price);
  if (intent.stopPrice !== undefined) validatePrice(driver, intent.stopPrice);
  return {
    ...(market ? { type: 'market' as const } : {}),
    ...(intent.stopPrice === undefined ? {} : { stopPrice: intent.stopPrice }),
    ...(timeInForce ? { timeInForce } : {}),
    clientOrderId: orderId(clientOrderId),
    ticker: stockTicker(driver, instrument.ticker),
    side,
    qty,
    price,
  };
}

export function validatePrice(driver: Broker, price: number) {
  if (!Number.isFinite(price) || price <= 0) throw executionError('rejected', 'Invalid limit price.');
  if (driver.priceStep) {
    const ticks = price / driver.priceStep;
    const nearest = Math.round(ticks);
    if (!Number.isSafeInteger(nearest) || nearest < 1 || Math.abs(ticks - nearest) > 1e-7)
      throw executionError('rejected', 'Invalid price increment.');
  }
}

/** 挂单会原样进入对账日志，只投影允许字段。单号、数量或成交矛盾时不能将残页当成完整快照。 */
export function openOrderViews(driver: Broker, orders: readonly OpenOrder[]) {
  const venues = new Set<string>();
  const clients = new Set<string>();
  return orders.map((order) => {
    const venueOrderId = identifier(order.venueOrderId);
    const clientOrderId = order.clientOrderId === undefined ? undefined : identifier(order.clientOrderId);
    const { side, qty, price, filledQty, filledNotional, triggerPrice, type = 'limit' } = order;
    if (
      venues.has(venueOrderId) ||
      (clientOrderId !== undefined && clients.has(clientOrderId)) ||
      !['buy', 'sell'].includes(side) ||
      !['market', 'limit'].includes(type) ||
      !Number.isSafeInteger(qty) ||
      !Number.isSafeInteger(filledQty) ||
      filledQty < 0 ||
      filledQty >= qty ||
      !Number.isFinite(price) ||
      price < 0 ||
      (type === 'limit' && !price) ||
      (triggerPrice !== undefined && (!Number.isFinite(triggerPrice) || triggerPrice <= 0)) ||
      (filledNotional !== undefined &&
        (!Number.isFinite(filledNotional) || (filledQty ? filledNotional <= 0 : filledNotional !== 0)))
    )
      throw executionError('venue-error', 'Inconsistent broker open orders.');
    venues.add(venueOrderId);
    if (clientOrderId !== undefined) clients.add(clientOrderId);
    return {
      ...(triggerPrice === undefined ? {} : { triggerPrice }),
      id: venueOrderId,
      venueOrderId,
      ...(clientOrderId === undefined ? {} : { clientOrderId }),
      instrument: { venue: driver.id, market: 'stock', ticker: identifier(driver.ticker(order.ticker)) },
      side,
      type,
      qty,
      price,
      filledQty,
      ...(filledNotional === undefined ? {} : { filledNotional }),
    };
  });
}

export function statusView(order: RestingOrder, result: Progress): OrderStatusView {
  const { status, filledQty, avgPrice, fee } = result;
  const filledNotional = filledQty === 0 ? 0 : filledQty * (avgPrice ?? NaN);
  if (
    !['open', 'canceled', 'expired', 'filled', 'rejected', 'unknown'].includes(status) ||
    !Number.isSafeInteger(filledQty) ||
    filledQty < order.filledQty ||
    filledQty > order.qty ||
    !Number.isFinite(filledNotional) ||
    filledNotional < (order.filledNotional ?? 0) ||
    (fee !== undefined && (!Number.isFinite(fee) || fee < 0)) ||
    (status === 'open' && filledQty === order.qty) ||
    (status === 'rejected' && filledQty !== 0) ||
    (status === 'filled' && filledQty !== order.qty) ||
    (filledQty > 0 && (avgPrice === undefined || !(avgPrice > 0)))
  ) {
    throw executionError('unknown', 'Incomplete or inconsistent broker fill.');
  }
  return {
    status: status === 'open' && filledQty > 0 ? 'partial' : status,
    filledQty,
    filledNotional,
    ...(fee === undefined ? {} : { feeNotional: fee }),
    venueOrderId: order.venueOrderId,
  };
}
