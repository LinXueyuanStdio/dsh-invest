import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Balance, BrokerContext, BrokerDriver, OpenOrder, OrderRef, Progress, Ticket } from '../driver.ts';

type LocalConfig = Omit<BrokerDriver, 'fields' | 'snapshot' | 'place' | 'status' | 'cancel' | 'openOrders' | 'modifyPrice'> & {
  supportsOpenOrders?: boolean; supportsModifyPrice?: boolean;
};

function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid broker gateway configuration or response');
}

export function mainlandTicker(raw: string): string {
  const value = raw.trim().toUpperCase();
  if (/^60[0135]\d{3}(?:\.SH)?$/.test(value)) return value.slice(0, 6) + '.SH';
  if (/^(?:00[0123]|30[01])\d{3}(?:\.SZ)?$/.test(value)) return value.slice(0, 6) + '.SZ';
  throw new Error('Expected a supported Shanghai or Shenzhen A share');
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validId(value: unknown): asserts value is string {
  check(typeof value === 'string' && value.trim().length && value.length <= 256 && value !== '0');
}

export function localBroker(config: LocalConfig): BrokerDriver {
  async function call(ctx: BrokerContext, operation: string, args?: Ticket | OrderRef | (Ticket & OrderRef & { newPrice: number })): Promise<unknown> {
    const { account, instance, port, secret } = ctx.credentials;
    check(config.modes.includes(ctx.mode) && account && instance && port && secret);
    check(/^[1-9]\d{3,4}$/.test(port) && +port >= 1024 && +port <= 65535 && /^[0-9a-f]{64}$/.test(secret));
    const nonce = randomBytes(16).toString('hex');
    const sign = (message: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(message).digest('hex');
    const body = JSON.stringify({ provider: config.id, mode: ctx.mode, account, instance, nonce, at: ctx.now(), operation, args });
    const response = await ctx.fetch('http://127.0.0.1:' + port + '/broker', {
      method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Broker-Signature': sign(body) },
    });
    if (response.status !== 200) throw new Error('Local broker gateway failed (' + response.status + ')');
    try {
      const { payload, signature } = JSON.parse(await response.text());
      check(typeof payload === 'string' && typeof signature === 'string' && /^[0-9a-f]{64}$/.test(signature));
      check(timingSafeEqual(Buffer.from(signature), Buffer.from(sign(nonce + '.' + payload))));
      return JSON.parse(payload);
    } catch {
      throw new Error('Unauthenticated or invalid local broker response');
    }
  }
  function validate(order: Ticket) {
    validId(order.clientOrderId);
    check(order.timeInForce === undefined);
    check(['buy', 'sell'].includes(order.side) && isAmount(order.price) && order.price > 0);
    check(Number.isSafeInteger(order.qty) && order.qty > 0 && order.qty % (config.lotSize ?? 1) === 0);
    if (config.priceStep) {
      const ticks = order.price / config.priceStep;
      check(Math.abs(ticks - Math.round(ticks)) < 1e-8);
    }
  }
  function progress(result: Progress) {
    check(['open', 'filled', 'canceled', 'rejected', 'expired', 'unknown'].includes(result.status));
    check(isAmount(result.filledQty) && (result.status !== 'filled' || result.filledQty > 0));
    if (result.filledQty) check(isAmount(result.avgPrice) && result.avgPrice > 0);
    if (result.fee !== undefined) check(isAmount(result.fee));
    return result;
  }
  const { supportsOpenOrders, supportsModifyPrice, ...base } = config;
  return {
    ...base,
    ...(supportsModifyPrice ? {
      async modifyPrice(ctx: BrokerContext, ref: OrderRef, ticket: Ticket, price: number) {
        validId(ref.venueOrderId);
        check(ticket.clientOrderId === ref.clientOrderId && ticket.price !== price);
        validate(ticket);
        validate({ ...ticket, price });
        const result = progress(await call(ctx, 'modifyPrice', {
          ...ticket, venueOrderId: ref.venueOrderId, ticker: config.ticker(ticket.ticker), newPrice: price,
        }) as Progress);
        check(Number.isSafeInteger(result.filledQty) && result.filledQty <= ticket.qty);
        check(result.status === (result.filledQty === ticket.qty ? 'filled' : 'open'));
        return result;
      },
    } : {}),
    ...(supportsOpenOrders ? {
      async openOrders(ctx: BrokerContext): Promise<OpenOrder[]> {
        const rows = await call(ctx, 'openOrders');
        check(Array.isArray(rows));
        const seen = new Set<string>();
        return rows.map((row: OpenOrder) => {
          validId(row.venueOrderId);
          // The gateway stores only hashes. An SDK remark is not the original client ID.
          check(row.clientOrderId === undefined && !seen.has(row.venueOrderId));
          seen.add(row.venueOrderId);
          check(row.type === 'limit' && (row.side === 'buy' || row.side === 'sell'));
          check(isAmount(row.price) && row.price > 0 && Number.isSafeInteger(row.qty));
          check(Number.isSafeInteger(row.filledQty) && row.filledQty >= 0 && row.filledQty < row.qty);
          check(isAmount(row.filledNotional) && (row.filledQty === 0) === (row.filledNotional === 0));
          return { ...row, ticker: config.ticker(row.ticker) };
        });
      },
    } : {}),
    identityFields: ['account', 'instance'],
    fields: [
      { key: 'account', label: 'Account', required: true, secret: true },
      { key: 'instance', label: 'Terminal instance', required: true, secret: false },
      { key: 'port', label: 'Local gateway port', required: true, secret: false },
      { key: 'secret', label: 'Gateway HMAC key', required: true, secret: true },
    ],
    async snapshot(ctx) {
      const balance = await call(ctx, 'snapshot') as Balance;
      check(isAmount(balance.cash) && Array.isArray(balance.positions) && typeof balance.readOnly === 'boolean');
      check(balance.availableCash === undefined || isAmount(balance.availableCash));
      check(balance.frozenCash === undefined || isAmount(balance.frozenCash));
      check(balance.equity === undefined || isAmount(balance.equity));
      for (const row of balance.positions) {
        check(typeof row.ticker === 'string' && row.ticker && isAmount(row.qty) && isAmount(row.avgPrice));
        check(row.markPrice === undefined || (isAmount(row.markPrice) && row.markPrice > 0));
        check(row.availableQty === undefined || (isAmount(row.availableQty) && row.availableQty <= row.qty));
      }
      return balance;
    },
    async place(ctx, order) {
      validate(order);
      const id = await call(ctx, 'place', { ...order, ticker: config.ticker(order.ticker) });
      validId(id);
      return id;
    },
    async status(ctx, ref) {
      const result = await call(ctx, 'status', ref) as Progress;
      return progress(result);
    },
    async cancel(ctx, ref) {
      const result = await call(ctx, 'cancel', ref);
      check(typeof result === 'boolean');
      return result;
    },
  };
}
