/** Chat-local baseline for one journal page. */
import type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectApprovals } from 'dsh-invest-executor-session-projection';
import type { ApprovalView } from './view.ts';
import type { ExecutorActionBaseline, ExecutorChatBaseline, ExecutorOpenTurnBaseline } from './journal.ts';
import { turnsOf } from './turn-outline.ts';
import type { OrderView } from './view.ts';

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isTerminalStatus(status: string): boolean {
  return status === 'filled' || status === 'canceled' || status === 'rejected'
    || status === 'expired' || status === 'unknown' || status === 'reconciled';
}

/** Build the Chat subset needed to render a page cut without full projections. */
export function buildExecutorChatBaseline(
  events: readonly ExecutorEvent[],
  asOfSeq: number,
): ExecutorChatBaseline {
  const prefix = events.filter((event) => event.seq <= asOfSeq);
  const turns = turnsOf(prefix);
  const open = [...turns].reverse().find((turn) => turn.status === 'open');
  const activity = prefix.map((event) => ({ seq: event.seq, time: event.time, type: event.type, data: event.data }));
  const openTurn: ExecutorOpenTurnBaseline | null = open === undefined ? null : {
    turn: open.turn,
    tickSeq: open.tickSeq,
    anchorSeq: open.anchorSeq,
    turnSeq: open.turnSeq,
    processStartSeq: open.turnSeq,
    stepKeys: activity.filter((event) => event.type.startsWith('step/') && objectOf(event.data)?.['turn'] === open.turn)
      .map((event) => `step:${open.turn}:${String(objectOf(event.data)?.['step'] ?? event.seq)}`),
    actionKeys: activity.filter((event) => event.type === 'action/call' && objectOf(event.data)?.['turn'] === open.turn)
      .map((event) => `action:${text(objectOf(event.data)?.['actionId']) || `seq:${event.seq}`}`),
    lastSeq: asOfSeq,
  };
  const results = new Set(activity.filter((event) => event.type === 'action/result' || event.type === 'action/rejected')
    .map((event) => text(objectOf(event.data)?.['actionId'])).filter(Boolean));
  const openActions: ExecutorActionBaseline[] = [];
  for (const event of activity) {
    if (event.type !== 'action/call') continue;
    const data = objectOf(event.data) ?? {};
    const actionId = text(data['actionId']);
    if (actionId === '' || results.has(actionId)) continue;
    const target = objectOf(data['target']);
    if (target === undefined) continue;
    openActions.push({
      actionId,
      name: text(data['name']),
      actor: text(data['actor']) as ActionCall['actor'],
      admission: text(data['admission']) as ActionCall['admission'],
      target: target as ActionCall['target'],
      seq: event.seq,
      time: event.time,
    });
  }
  const orders = new Map<string, OrderView>();
  for (const event of activity) {
    if (!event.type.startsWith('order/')) continue;
    const data = objectOf(event.data) ?? {};
    const clientOrderId = text(data['clientOrderId']) || text(data['orderId']);
    if (clientOrderId === '') continue;
    const status = text(data['status']) || event.type.slice('order/'.length);
    if (isTerminalStatus(status)) {
      orders.delete(clientOrderId);
      continue;
    }
    const executorId = text(data['executorId']);
    const accountId = text(data['accountId']);
    const mode = text(data['mode']);
    if (executorId === '' || accountId === '' || mode === '') continue;
    orders.set(clientOrderId, {
      clientOrderId,
      executorId,
      accountId,
      mode: mode as OrderView['mode'],
      status,
      qty: text(data['qty']),
      price: text(data['price']),
      ...(text(data['instrument']) === '' ? {} : { instrument: text(data['instrument']) }),
      ...(data['side'] === 'buy' || data['side'] === 'sell' ? { side: data['side'] } : {}),
      ...(data['orderType'] === 'market' || data['orderType'] === 'limit' ? { orderType: data['orderType'] } : {}),
      time: event.time,
    });
  }
  const activeApprovals: ApprovalView[] = projectApprovals(prefix)
    .filter((approval) => approval.status === 'pending')
    .map((approval) => ({
      actionId: approval.actionId,
      target: approval.target,
      order: approval.name,
      notional: '',
      remainingMs: 0,
      policy: approval.policy,
      deadline: approval.deadline,
    }));
  return {
    projectionAsOfSeq: asOfSeq,
    turns,
    openTurn,
    openActions,
    openOrders: [...orders.values()],
    activeApprovals,
  };
}
