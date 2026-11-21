import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type {
  FillState,
  OrderState,
  OrderStatus,
  PositionState,
  ReconcileDiff,
  TradeProjectionState,
} from './types.ts';
import { ProjectionError, foldEvents, type Projection } from './projection.ts';

const ORDER_STATUSES: readonly OrderStatus[] = [
  'intent', 'submitted', 'ack', 'partial', 'filled', 'canceled', 'rejected', 'expired', 'unknown', 'reconciled',
];

function record(value: unknown, detail: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionError('unknown', detail);
  return value as Record<string, unknown>;
}

function string(value: unknown, detail: string): string {
  if (typeof value !== 'string' || value === '') throw new ProjectionError('unknown', detail);
  return value;
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function mode(value: unknown): 'paper' | 'live' | 'testnet' | 'backtest' {
  if (value !== 'paper' && value !== 'live' && value !== 'testnet' && value !== 'backtest') throw new ProjectionError('unknown', 'mode must be paper, live, testnet or backtest');
  return value;
}

function positionKey(executorId: string, accountId: string, mode: 'paper' | 'live' | 'testnet' | 'backtest', instrument: string): string {
  return `${executorId}|${accountId}|${mode}|${instrument}`;
}

type PositionFill = FillState & { readonly instrument: string; readonly side: 'buy' | 'sell' };

function applyPosition(
  positions: Record<string, PositionState>,
  fill: PositionFill,
): void {
  const key = positionKey(fill.executorId, fill.accountId, fill.mode, fill.instrument);
  const previous = positions[key];
  const signed = fill.side === 'sell' ? -fill.qty : fill.qty;
  const prevQty = previous?.qty ?? 0;
  const prevAvg = previous?.avg ?? 0;
  const nextQty = prevQty + signed;
  let avg: number;
  let source: PositionState['source'] = 'fill';
  if (nextQty === 0) {
    avg = 0;
  } else if (previous?.source === 'snapshot' && Math.sign(prevQty) === Math.sign(nextQty)) {
    avg = prevAvg;
    source = 'snapshot';
  } else if (prevQty === 0 || Math.sign(prevQty) !== Math.sign(nextQty)) {
    avg = fill.price;
  } else {
    avg = (prevQty * prevAvg + signed * fill.price) / nextQty;
  }
  positions[key] = {
    executorId: fill.executorId,
    accountId: fill.accountId,
    mode: fill.mode,
    instrument: fill.instrument ?? '',
    qty: nextQty,
    avg,
    source,
    asOfSeq: fill.asOfSeq,
  };
}

function apply(state: TradeProjectionState, event: ExecutorEvent): TradeProjectionState {
  if (event.type === 'action/call') {
    const data = record(event.data, 'action data must be an object');
    const args = data['args'] === null || typeof data['args'] !== 'object' || Array.isArray(data['args'])
      ? undefined
      : data['args'] as Record<string, unknown>;
    const clientOrderId = typeof args?.['clientOrderId'] === 'string' ? args['clientOrderId'] : undefined;
    const instrument = typeof args?.['instrument'] === 'string' ? args['instrument'] : undefined;
    const side = args?.['side'] === 'buy' || args?.['side'] === 'sell' ? args['side'] : undefined;
    if (clientOrderId === undefined || instrument === undefined || side === undefined) return state;
    return { ...state, intents: { ...state.intents, [clientOrderId]: { instrument, side } } };
  }
  if (event.type.startsWith('order/')) {
    const data = record(event.data, 'order data must be an object');
    const clientOrderId = string(data['clientOrderId'], 'order needs clientOrderId');
    const existing = state.orders[clientOrderId];
    if (existing?.status === 'unknown' && event.type !== 'order/reconciled') return state;
    const rawStatus = event.type === 'order/reconciled' ? 'reconciled' : data['status'];
    if (typeof rawStatus !== 'string' || !ORDER_STATUSES.includes(rawStatus as OrderStatus)) {
      throw new ProjectionError('unknown', `order status ${String(rawStatus)} is invalid`);
    }
    const diff = event.type === 'order/reconciled' && Array.isArray(data['diff'])
      ? data['diff'] as ReconcileDiff[]
      : existing?.diff ?? [];
    const intent = state.intents[clientOrderId];
    const order: OrderState = {
      clientOrderId,
      executorId: string(data['executorId'] ?? existing?.executorId, 'order needs executorId'),
      accountId: string(data['accountId'] ?? existing?.accountId, 'order needs accountId'),
      mode: mode(data['mode'] ?? existing?.mode),
      status: rawStatus as OrderStatus,
      qty: number(data['qty'], existing?.qty ?? 0),
      price: number(data['price'], existing?.price ?? 0),
      filledQty: number(data['filledQty'], existing?.filledQty ?? 0),
      ...(typeof data['instrument'] === 'string'
        ? { instrument: data['instrument'] }
        : (existing?.instrument ?? intent?.instrument) === undefined ? {} : { instrument: existing?.instrument ?? intent?.instrument }),
      ...(data['side'] === 'buy' || data['side'] === 'sell'
        ? { side: data['side'] }
        : (existing?.side ?? intent?.side) === undefined ? {} : { side: existing?.side ?? intent?.side }),
      ...(data['orderType'] === 'market' || data['orderType'] === 'limit'
        ? { orderType: data['orderType'] }
        : existing?.orderType === undefined ? {} : { orderType: existing.orderType }),
      ...(typeof data['reduceOnly'] === 'boolean'
        ? { reduceOnly: data['reduceOnly'] }
        : existing?.reduceOnly === undefined ? {} : { reduceOnly: existing.reduceOnly }),
      ...(typeof data['leverage'] === 'number' && Number.isFinite(data['leverage'])
        ? { leverage: data['leverage'] }
        : existing?.leverage === undefined ? {} : { leverage: existing.leverage }),
      ...(typeof data['orderId'] === 'string' ? { venueOrderId: data['orderId'] } : existing?.venueOrderId === undefined ? {} : { venueOrderId: existing.venueOrderId }),
      diff,
      asOfSeq: event.seq,
    };
    return { ...state, orders: { ...state.orders, [clientOrderId]: order } };
  }

  if (event.type === 'fill/fill') {
    const data = record(event.data, 'fill data must be an object');
    const fillId = string(data['fillId'], 'fill needs fillId');
    if (state.fills[fillId] !== undefined) return state;
    const venueOrderId = typeof data['orderId'] === 'string' && data['orderId'] !== '' ? data['orderId'] : undefined;
    const matched = venueOrderId === undefined ? undefined : Object.values(state.orders).find((order) => order.venueOrderId === venueOrderId)
      ?? state.orders[venueOrderId];
    const orderId = matched?.clientOrderId ?? venueOrderId ?? string(data['clientOrderId'], 'fill needs orderId');
    const fill: FillState = {
      fillId,
      clientOrderId: orderId,
      executorId: string(data['executorId'], 'fill needs executorId'),
      accountId: string(data['accountId'], 'fill needs accountId'),
      mode: mode(data['mode']),
      // 权威 fill 不携带 instrument/side：先从已匹配的 order/intent 取；仍没有就保持空标的，
      // 不把空 key 记成真实标的。持仓由 position/snapshot 提供。
      ...(matched?.instrument ?? (typeof data['instrument'] === 'string' ? data['instrument'] : undefined)) === undefined ? {} : { instrument: matched?.instrument ?? data['instrument'] as string },
      ...(matched?.side ?? (data['side'] === 'buy' || data['side'] === 'sell' ? data['side'] : undefined)) === undefined ? {} : { side: matched?.side ?? data['side'] as 'buy' | 'sell' },
      qty: number(data['qty'], 0),
      price: number(data['price'], 0),
      fee: number(data['fee'], 0),
      source: data['source'] === 'external' ? 'external' : data['source'] === 'reconciled' ? 'reconciled' : 'session',
      asOfSeq: event.seq,
    };
    const positions: Record<string, PositionState> = { ...state.positions };
    if (fill.instrument !== undefined && fill.side !== undefined) applyPosition(positions, fill as PositionFill);
    const existingOrder = matched ?? state.orders[orderId];
    const orders = existingOrder === undefined || existingOrder.status === 'unknown'
      ? state.orders
      : { ...state.orders, [existingOrder.clientOrderId]: { ...existingOrder, filledQty: existingOrder.filledQty + fill.qty, asOfSeq: event.seq } };
    return { ...state, fills: { ...state.fills, [fillId]: fill }, positions, orders };
  }

  if (event.type === 'position/snapshot') {
    const data = record(event.data, 'position snapshot data must be an object');
    const executorId = string(data['executorId'], 'snapshot needs executorId');
    const accountId = string(data['accountId'], 'snapshot needs accountId');
    const m = mode(data['mode']);
    const instrument = string(data['instrument'], 'snapshot needs instrument');
    const key = positionKey(executorId, accountId, m, instrument);
    const position: PositionState = {
      executorId,
      accountId,
      mode: m,
      instrument,
      qty: number(data['qty'], 0),
      avg: number(data['avg'], 0),
      source: 'snapshot',
      asOfSeq: event.seq,
    };
    return { ...state, positions: { ...state.positions, [key]: position } };
  }
  return state;
}

export const tradeProjection: Projection<TradeProjectionState> = {
  initialState: () => ({ intents: {}, orders: {}, fills: {}, positions: {} }),
  apply,
};

export function projectTrades(events: readonly ExecutorEvent[]): TradeProjectionState {
  return foldEvents(tradeProjection, events);
}
