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

/**
 * Extend a checkpoint baseline with the events after its cut. The checkpoint is
 * always a real baseline built by buildExecutorChatBaseline, so this function
 * only applies the bounded tail; it is what keeps history pages from O(n)
 * folding the whole log.
 */
export function extendExecutorChatBaseline(
  base: ExecutorChatBaseline,
  events: readonly ExecutorEvent[],
  asOfSeq: number,
): ExecutorChatBaseline {
  const turns = new Map(base.turns.map((turn) => [turn.turn, turn]));
  const actions = new Map(base.openActions.map((action) => [action.actionId, action]));
  const orders = new Map(base.openOrders.map((order) => [order.clientOrderId, order]));
  const approvals = new Map(base.activeApprovals.map((approval) => [approval.actionId, approval]));
  let openTurn = base.openTurn;
  let lastTick: { seq: number; time: number } | undefined;
  for (const event of events) {
    if (event.seq > asOfSeq) break;
    const data = objectOf(event.data) ?? {};
    if (event.type === 'clock/tick') { lastTick = { seq: event.seq, time: event.time }; continue; }
    const rawTurn = data['turn'];
    const turn = typeof rawTurn === 'number' && Number.isSafeInteger(rawTurn) && rawTurn > 0 ? rawTurn : undefined;
    if (event.type === 'turn/start' && turn !== undefined) {
      const trigger = objectOf(data['trigger']);
      const tickSeq = typeof trigger?.['tickSeq'] === 'number' ? trigger['tickSeq'] as number : null;
      turns.set(turn, {
        turn,
        anchorSeq: lastTick?.seq ?? event.seq,
        turnSeq: event.seq,
        tickSeq,
        startSeq: event.seq,
        time: lastTick?.time ?? event.time,
        status: 'open',
      });
      openTurn = {
        turn,
        tickSeq,
        anchorSeq: lastTick?.seq ?? event.seq,
        turnSeq: event.seq,
        processStartSeq: event.seq,
        stepKeys: [],
        actionKeys: [],
        lastSeq: asOfSeq,
      };
      continue;
    }
    if (event.type === 'turn/end' && turn !== undefined) {
      const previous = turns.get(turn);
      const reason = text(data['reason']);
      turns.set(turn, {
        turn,
        anchorSeq: previous?.anchorSeq ?? lastTick?.seq ?? event.seq,
        turnSeq: previous?.turnSeq ?? event.seq,
        tickSeq: previous?.tickSeq ?? null,
        startSeq: previous?.startSeq ?? event.seq,
        endSeq: event.seq,
        time: previous?.time ?? lastTick?.time ?? event.time,
        status: reason === 'error' ? 'error' : reason === 'aborted' ? 'aborted' : reason === 'interrupted' ? 'interrupted' : 'closed',
        ...(reason === '' ? {} : { reason }),
      });
      if (openTurn?.turn === turn) openTurn = null;
      continue;
    }
    if (event.type === 'step/start' && turn !== undefined && openTurn !== null && openTurn.turn === turn) {
      openTurn = { ...openTurn, stepKeys: [...openTurn.stepKeys, `step:${String(turn)}:${String(data['step'] ?? event.seq)}`] };
      continue;
    }
    if (event.type === 'action/call') {
      const actionId = text(data['actionId']);
      const target = objectOf(data['target']);
      if (actionId !== '' && target !== undefined) {
        actions.set(actionId, {
          actionId,
          name: text(data['name']),
          actor: text(data['actor']) as ActionCall['actor'],
          admission: text(data['admission']) as ActionCall['admission'],
          target: target as ActionCall['target'],
          seq: event.seq,
          time: event.time,
        });
        if (openTurn !== null && openTurn.turn === turn) openTurn = { ...openTurn, actionKeys: [...openTurn.actionKeys, `action:${actionId}`] };
      }
      continue;
    }
    if (event.type === 'action/result' || event.type === 'action/rejected') {
      const actionId = text(data['actionId']);
      if (actionId !== '') { actions.delete(actionId); approvals.delete(actionId); }
      continue;
    }
    if (event.type === 'risk/assess' && data['verdict'] === 'ask') {
      const actionId = text(data['actionId']);
      const call = actions.get(actionId);
      if (actionId !== '' && call !== undefined) {
        approvals.set(actionId, {
          actionId,
          target: call.target,
          order: call.name,
          notional: '',
          remainingMs: 0,
          policy: text(data['policy']) || 'human-approval',
          deadline: typeof data['deadline'] === 'number' ? data['deadline'] : 0,
        });
      }
      continue;
    }
    if (event.type.startsWith('order/')) {
      const clientOrderId = text(data['clientOrderId']) || text(data['orderId']);
      if (clientOrderId === '') continue;
      const status = text(data['status']) || event.type.slice('order/'.length);
      if (status === 'filled' || status === 'canceled' || status === 'rejected' || status === 'expired' || status === 'unknown' || status === 'reconciled') {
        orders.delete(clientOrderId);
      } else {
        const executorId = text(data['executorId']);
        const accountId = text(data['accountId']);
        const mode = text(data['mode']);
        if (executorId !== '' && accountId !== '' && mode !== '') {
          orders.set(clientOrderId, {
            clientOrderId, executorId, accountId, mode: mode as OrderView['mode'], status,
            qty: text(data['qty']), price: text(data['price']),
            ...(text(data['instrument']) === '' ? {} : { instrument: text(data['instrument']) }),
            ...(data['side'] === 'buy' || data['side'] === 'sell' ? { side: data['side'] } : {}),
            ...(data['orderType'] === 'market' || data['orderType'] === 'limit' ? { orderType: data['orderType'] } : {}),
            time: event.time,
          });
        }
      }
    }
  }
  if (openTurn !== null) openTurn = { ...openTurn, lastSeq: asOfSeq };
  return {
    projectionAsOfSeq: asOfSeq,
    turns: [...turns.values()].sort((left, right) => left.anchorSeq - right.anchorSeq),
    openTurn,
    openActions: [...actions.values()],
    openOrders: [...orders.values()],
    activeApprovals: [...approvals.values()],
  };
}
