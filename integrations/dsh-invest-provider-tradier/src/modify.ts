import { executionError, number, record, type BrokerDriver } from 'dsh-invest-broker';
import { lookup, orderId, request } from './driver.ts';

/** Tradier 原地 PUT，客户标签、方向和数量都不变。接口受理后还需核实新价。 */
export const modifyPrice: NonNullable<BrokerDriver['modifyPrice']> = async (ctx, ref, ticket, price) => {
  async function current() {
    const { order, tag, progress } = await lookup(ctx, ref);
    if (
      order.type !== 'limit' ||
      tag !== ref.clientOrderId ||
      order.symbol !== ticket.ticker ||
      order.side !== ticket.side ||
      number(order.quantity) !== ticket.qty ||
      (order.account_number != null && order.account_number !== ctx.credentials.accountId)
    ) {
      throw new Error('Mismatched Tradier order');
    }
    return { price: number(order.price), state: order.status, progress };
  }
  const before = await current();
  if (
    !['open', 'partially_filled'].includes(String(before.state)) ||
    before.price !== ticket.price ||
    before.progress.filledQty >= ticket.qty
  ) {
    throw executionError('rejected', 'Tradier order changed or no longer working.');
  }
  const form = new URLSearchParams({ type: 'limit', duration: 'day', price: String(price), tag: ref.clientOrderId });
  const result = record((await request(ctx, '/orders/' + ref.venueOrderId, 'PUT', form.toString())).order);
  if (orderId(result.id) !== ref.venueOrderId || result.status !== 'ok')
    throw new Error('Unconfirmed Tradier amendment');
  const after = await current();
  if (after.price !== price || after.progress.filledQty < before.progress.filledQty)
    throw new Error('Tradier amendment not reflected');
  return after.progress;
};
