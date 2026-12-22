/** 有界 L2 + 主动成交模拟。看不到撤单的先后位置，缩量不直接推进队列。 */
import type { PaperOrderFlow } from 'dsh-invest';

export interface QueuePosition {
  epoch: string;
  seq: number;
  /** 超出可见档位时未知，不能假设排在第一。 */
  ahead?: number;
  priority: number;
}

interface QueueOrder {
  readonly side: 'buy' | 'sell';
  readonly price: number;
  readonly qty: number;
  readonly createdAt: number;
  readonly filledQty: number;
  queue?: QueuePosition;
}

export function parseQueue(value: unknown): QueuePosition | undefined {
  if (value === undefined) return undefined;
  const q = value as QueuePosition;
  if (!q || typeof q.epoch !== 'string' || !Number.isSafeInteger(q.seq) || q.seq < 0
    || !Number.isSafeInteger(q.priority) || q.priority < 0
    || (q.ahead !== undefined && (!Number.isFinite(q.ahead) || q.ahead < 0))) {
    throw new Error('paper-queue-state-corrupt');
  }
  return { ...q };
}

function visible(flow: PaperOrderFlow, order: QueueOrder): number | undefined {
  const levels = order.side === 'buy' ? flow.depth.bids : flow.depth.asks;
  const last = levels.at(-1);
  if (!last || (order.side === 'buy' ? last.price > order.price : last.price < order.price)) return undefined;
  return levels.find((level) => level.price === order.price)?.volume ?? 0;
}

export function joinQueue(flow: PaperOrderFlow | null, order: QueueOrder, others: readonly QueueOrder[]) {
  const priority = others.reduce((n, other) => Math.max(n, other.queue?.priority ?? 0), 0) + 1;
  order.queue = flow ? { epoch: flow.epoch, seq: flow.seq, ahead: visible(flow, order), priority }
    : { epoch: '', seq: 0, priority };
}

/** 必须一次传入同一账本、同一标的的全部挂单。每笔成交的量只分配一次。 */
export function advanceQueue<T extends QueueOrder>(flow: PaperOrderFlow, orders: T[]): Map<T, number> {
  const fills = new Map<T, number>();
  const start = flow.trades[0]?.seq ?? flow.seq + 1;
  const active = orders.filter((order) => {
    const q = order.queue;
    if (!q) return false;
    if (q.epoch !== flow.epoch || q.seq < start - 1) {
      // 断线、重启、丢帧都重新排在可见量之后，跳过缺口期间的成交。
      order.queue = { epoch: flow.epoch, seq: flow.seq, priority: q.priority, ahead: visible(flow, order) };
      return false;
    }
    if (q.seq === flow.seq) q.ahead ??= visible(flow, order);
    return q.seq < flow.seq;
  }).sort((a, b) => a.side !== b.side ? (a.side === 'buy' ? -1 : 1)
    : (a.side === 'buy' ? b.price - a.price : a.price - b.price)
      || a.queue!.priority - b.queue!.priority || a.createdAt - b.createdAt);
  if (!active.length) return fills;
  for (const trade of flow.trades) {
    if (!trade.side) continue;
    let left = trade.amount;
    let external = 0;
    for (const order of active) {
      const q = order.queue!;
      if (q.seq >= trade.seq || trade.timestamp <= order.createdAt || order.side === trade.side
        || (order.side === 'buy' ? trade.price > order.price : trade.price < order.price)) continue;
      if (trade.price !== order.price) {
        // 更差价位已有成交，本档前方的公开委托已被穿透。
        q.ahead = 0;
      } else {
        if (q.ahead === undefined) continue;
        // 同价各自记的是公开盘口量，已经扣过的公共部分不能再扣。
        const consumed = Math.min(left, Math.max(0, q.ahead - external));
        left -= consumed;
        external += consumed;
        q.ahead = Math.max(0, q.ahead - external);
      }
      const previous = fills.get(order) ?? 0;
      const qty = Math.min(left, order.qty - order.filledQty - previous);
      if (qty > 0) {
        fills.set(order, previous + qty);
        left -= qty;
      }
    }
  }
  for (const order of active) {
    order.queue!.seq = flow.seq;
    order.queue!.ahead ??= visible(flow, order);
  }
  return fills;
}

/** 同一账本不能反复吃同一张盘口。账本校验和成交均成功后才扣档位。 */
const taken = new WeakMap<object, Map<string, { at: number; used: Map<number, number> }>>();

export function sweepDepth(book: object, flow: PaperOrderFlow, side: 'buy' | 'sell', qty: number,
  limit?: number, inverse = false) {
  let byStream = taken.get(book);
  if (!byStream) { byStream = new Map(); taken.set(book, byStream); }
  const key = flow.epoch + side;
  const at = flow.depth.asOf ?? flow.seq;
  let ledger = byStream.get(key);
  if (!ledger || ledger.at !== at) {
    ledger = { at, used: new Map() };
    byStream.set(key, ledger);
  }
  const used = ledger.used;
  const next = new Map<number, number>();
  let filled = 0;
  let value = 0;
  for (const level of side === 'buy' ? flow.depth.asks : flow.depth.bids) {
    if (limit !== undefined && (side === 'buy' ? level.price > limit : level.price < limit)) break;
    const previous = next.get(level.price) ?? used.get(level.price) ?? 0;
    const size = Math.min(qty - filled, level.volume - previous);
    if (size <= 0) continue;
    next.set(level.price, previous + size);
    value += inverse ? size / level.price : size * level.price;
    filled += size;
    if (filled >= qty) break;
  }
  return {
    qty: filled,
    price: filled === 0 ? 0 : inverse ? filled / value : value / filled,
    commit() { for (const [price, size] of next) used.set(price, size); },
  };
}
