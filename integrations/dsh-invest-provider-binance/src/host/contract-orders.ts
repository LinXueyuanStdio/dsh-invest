import type { ContractReplay } from 'dsh-invest';
import { advanceQueue } from 'dsh-invest-executor-paper';
import { matchPaperOrder } from './binance-paper-orders.ts';
import type { ContractRules } from './contract-replay.ts';

/** 逐笔已由行情湖按成交 ID 排序。同毫秒的不同成交分别推进，成交量只分配一次。 */
export function contractOrders(rules: ContractRules): ContractReplay['match'] {
  return (orders, trade) => {
    const fills: ReturnType<ContractReplay['match']> = new Map();
    const queue = [];
    const { price, timestamp: at } = trade;
    const bar = { at, open: price, high: price, low: price, close: price };
    for (const leg of orders) {
      const { side, stop, limit, qty } = leg;
      const conditional = stop !== undefined && !leg.activated;
      if (conditional || limit === undefined || leg.aggressive) {
        if (leg.aggressive && price === limit) continue;
        const order: Parameters<typeof matchPaperOrder>[0] = {
          type: limit === undefined ? 'market' : 'limit', side, status: 'open',
          entryType: limit === undefined ? (conditional ? 'stop-market' : 'market') : (conditional ? 'stop-limit' : 'limit'),
          price: limit ?? price, stopPrice: conditional ? stop : undefined, stopKind: 'stop',
          timeInForce: 'GTC', postOnly: false, activated: false, barAt: at,
        };
        const hit = matchPaperOrder(order, bar, true);
        if (hit.kind === 'reject') throw new Error(hit.reason);
        if (order.triggeredAt !== undefined) leg.activated = true;
        if (hit.kind === 'fill') fills.set(leg, { price: hit.price, qty, maker: false });
        // 刚触发的止损限价单从下一笔开始排队。
        continue;
      }
      queue.push({ leg, price: limit, side, qty, filledQty: 0, createdAt: at - 1,
        queue: { epoch: rules.symbol, seq: 0, priority: leg.priority } });
    }
    if (!queue.length) return fills;
    const amount = rules.inverse ? trade.contracts : trade.amount;
    if (!amount || !trade.side) throw Object.assign(new Error('挂单撮合缺少逐笔方向或合约数量'), { code: 'data-unavailable' });
    // 此处每次交付一个已排序的成交切片，所有挂单均在该笔之前生效。
    const matches = advanceQueue({ tier: 'trades', epoch: rules.symbol, seq: 1,
      trades: [{ ...trade, amount, seq: 1 }] }, queue);
    for (const [order, size] of matches) {
      fills.set(order.leg, { qty: size, price: order.price, maker: true });
    }
    return fills;
  };
}
