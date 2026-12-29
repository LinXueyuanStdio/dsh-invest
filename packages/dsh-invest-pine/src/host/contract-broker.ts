import type { ContractReplay, ScriptTrade } from 'dsh-invest';
import type { Context } from 'pinets';

type State = NonNullable<Context['strategy']>;
type Order = State['pending_orders'][number];
type Leg = Parameters<ContractReplay['match']>[0][number];
type Fill = Parameters<ReturnType<ContractReplay['start']>['advance']>[1][number];
type Method = NonNullable<Fill['execution']>['method'];
type Runtime = typeof import('pinets');

// 同一笔挂单的余量不是新的加仓请求。
const fragments = new WeakMap<Order, number>();

function legs(state: State, tick: number, closing: boolean, index: number, reference?: number) {
  const active = new Map<Leg, { order: Order; method: Method }>();
  for (const order of state.pending_orders) {
    if (order.status !== 'pending') continue;
    if (order.trail_offset !== undefined) throw new Error('合约逐笔回测不支持移动止损');
    if (closing && (order.bar !== index || (!order.immediately && !state.config.process_orders_on_close))) continue;
    const exit = order.category === 'exit';
    const trade = exit && state.opentrades.find(t => (!order.from_entry || order.from_entry === t.entry_id)
      && !t._exits_filled?.has(order.id));
    if (exit && !trade) continue;
    if (trade) order._placedWithPosition = true;
    const dir = trade ? -Math.sign(trade.size) : order.direction;
    let qty = order.qty;
    if (trade) {
      const held = state.opentrades.reduce((sum, t) => sum + (!order.from_entry || t.entry_id === order.from_entry ? Math.abs(t.size) : 0), 0);
      qty = Math.min(held, qty || held * (order.qty_percent ?? 100) / 100);
    }
    let { limit, stop } = order;
    if (trade) {
      const entry = trade._bracket_entry ?? trade.entry_price;
      // Pine v5 绝对价优先，v6 取离入场价较近的一腿。PineTS 再校验各笔可退出量。
      const level = (price: number | undefined, count: number | undefined, sign: number) => {
        if (count === undefined || (order._priceLegsWin && price !== undefined)) return price;
        const relative = Number((Math.round(entry / tick + sign * count) * tick).toPrecision(14));
        return price === undefined || sign * (relative - price) < 0 ? relative : price;
      };
      limit = level(limit, order.profit, -dir);
      stop = level(stop, order.loss, dir);
    }
    const base = { side: dir > 0 ? 'buy' as const : 'sell' as const, qty, priority: order._placed ?? 0 };
    if (exit && (limit !== undefined || stop !== undefined)) {
      if (stop !== undefined) active.set({ ...base, stop }, { order, method: 'stop-loss' });
      if (limit !== undefined) active.set({ ...base, limit }, { order, method: 'take-profit' });
    } else {
      const method = closing && order.type === 'market' ? 'immediate' : order.type;
      // 限价在提交时已越过最新成交价，首次可成交时检查能否主动吃单。
      const aggressive = order.bar === index - (closing ? 0 : 1) && reference !== undefined && limit !== undefined && stop === undefined
        && dir * (limit - reference) > 0 && !fragments.has(order);
      active.set({ ...base, limit, stop, activated: order._stopTriggered, aggressive },
        { order, method });
    }
  }
  return active;
}

/** 交易所选中可成交的腿后，把单笔成交作为 PineTS 原生收盘撮合的一次输入。
 * 只运行 broker，不重复运行用户脚本。其余订单留在同一队列参与 OCA、退出量预留及撤单。 */
async function execute(runtime: Runtime, ctx: Context, order: Order, price: number, qty: number, time: number) {
  const state = ctx.strategy!;
  const before = state.closedtrades.length;
  const opened = new Set(state.opentrades);
  const pending = state.pending_orders.map(o => ({ o, bar: o.bar }));
  const onClose = state.config.process_orders_on_close;
  const original = order.qty;
  const pyramiding = state.config.pyramiding;
  const stamp = { openTime: time, closeTime: time + 1, open: price, high: price, low: price, close: price, volume: qty };
  const broker = new runtime.PineTS([stamp], 'REPLAY', '1');
  try {
    for (const { o } of pending) o.bar = o === order ? ctx.idx : -1;
    state.config.process_orders_on_close = true;
    if (order.category === 'entry' && fragments.has(order)) {
      state.config.pyramiding = Math.max(pyramiding ?? 1, state.opentrades.length + 1);
    }
    order.qty = qty;
    await broker.runPretranspiled((frame: Context) => {
      frame.idx = ctx.idx;
      frame.pine.syminfo = ctx.pine.syminfo;
      frame.strategy = state;
    });
  } finally {
    for (const { o, bar } of pending) o.bar = bar;
    state.config.process_orders_on_close = onClose;
    state.config.pyramiding = pyramiding;
    order.qty = original;
  }
  const fills = state.closedtrades.slice(before).map(t => ({ quantity: -t.size, price: t.exit_price! }));
  for (const row of state.opentrades) {
    if (!opened.has(row)) fills.push({ quantity: row.size, price: row.entry_price });
  }
  return fills;
}

export async function matchTrades(runtime: Runtime, replay: ContractReplay, ctx: Context,
  tape: readonly ScriptTrade[], closing: boolean, reference?: number): Promise<Fill[]> {
  const state = ctx.strategy!;
  const fills: Fill[] = [];
  let active = legs(state, replay.tick, closing, ctx.idx, reference);
  if (!active.size) return fills;
  if (closing && !tape.length) throw Object.assign(new Error('立即成交缺少收盘逐笔'), { code: 'data-unavailable' });
  for (const trade of closing ? tape.slice(-1) : tape) {
    if (!active.size) break;
    const matches = replay.match([...active.keys()], trade);
    for (const [leg, { order }] of active) {
      if (leg.activated) order._stopTriggered = true;
      leg.aggressive = false;
    }
    for (const [leg, match] of matches) {
      const { order, method } = active.get(leg)!;
      if (order.status !== 'pending' || !state.pending_orders.includes(order)) continue;
      if (order._stopTriggered && order.type === 'stop-limit') {
        order.type = 'limit';
        order.stop = undefined;
      }
      const oldSide = Math.sign(state.position_size);
      const rows = await execute(runtime, ctx, order, match.price, match.qty, trade.timestamp);
      const execution = {
        orderId: order.id, orderQty: fragments.get(order) ?? leg.qty, tradeId: trade.id,
        tradePrice: trade.price, method, maker: match.maker,
      };
      for (const row of rows) fills.push({ ...row, time: trade.timestamp, execution });
      if (oldSide && oldSide !== Math.sign(state.position_size)) {
        state.pending_orders = state.pending_orders.filter(other => other.category !== 'exit'
          || other._attachedAtReversal || !other._placedWithPosition);
      }
      const remaining = Number((leg.qty - match.qty).toPrecision(14));
      if (rows.length && remaining > 1e-9 && (order.category !== 'exit' || state.position_size) && !state.pending_orders.includes(order)) {
        fragments.set(order, fragments.get(order) ?? leg.qty);
        order.qty = remaining;
        order.status = 'pending';
        for (const t of state.opentrades) t._exits_filled?.delete(order.id);
        state.pending_orders.push(order);
      }
    }
    if (matches.size) active = legs(state, replay.tick, closing, ctx.idx);
  }
  return fills;
}
