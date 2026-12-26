import type { OrderIntent, OrderStatusView, RestingOrder, TradingAccount } from 'dsh-invest';
import type { Broker, BrokerDriver, OrderRef, Progress, Ticket } from './driver.ts';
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
  if (
    intent.type !== 'limit' ||
    intent.accountId !== account.id ||
    instrument.venue !== driver.id ||
    (instrument.market ?? 'stock') !== 'stock' ||
    !['buy', 'sell'].includes(side) ||
    intent.orderClass ||
    intent.takeProfit ||
    intent.stopLoss ||
    intent.stopKind ||
    intent.stopPrice !== undefined ||
    intent.trailingStop ||
    intent.postOnly ||
    intent.reduceOnly ||
    (intent.leverage ?? 1) !== 1 ||
    intent.session !== undefined ||
    intent.timeInForce !== undefined ||
    intent.notional !== undefined ||
    !Number.isSafeInteger(qty) ||
    qty <= 0 ||
    qty % (driver.lotSize ?? 1) !== 0 ||
    !(intent.limitPrice > 0) ||
    !Number.isFinite(qty * intent.limitPrice)
  ) {
    throw executionError('rejected', 'Expected a regular day limit order for this cash account.');
  }
  const price = intent.limitPrice;
  if (driver.priceStep) {
    const ticks = price / driver.priceStep;
    if (Math.abs(ticks - Math.round(ticks)) > 1e-7) throw executionError('rejected', 'Invalid price increment.');
  }
  return {
    clientOrderId: orderId(clientOrderId),
    ticker: stockTicker(driver, instrument.ticker),
    side,
    qty,
    price,
  };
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
