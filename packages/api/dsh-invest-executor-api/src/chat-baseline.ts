/** 一页 journal 所需的 chat 局部状态：从 事件与快照折叠，不重放整份投影。 */
import type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ApprovalView, ExecutorTurnView, OrderView } from './view.ts';
import type { ExecutorActionBaseline, ExecutorChatBaseline, ExecutorOpenTurnBaseline } from './journal.ts';
import { turnsOf } from './turn-outline.ts';

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const OPEN_ORDER_STATUSES = new Set(['intent', 'ack', 'partial', 'unknown']);

function orderStatusOf(data: Record<string, unknown> | undefined): string {
  return text(data?.['status']);
}

function openOrdersOf(prefix: readonly ExecutorEvent[]): OrderView[] {
  const orders = new Map<string, OrderView>();
  for (const event of prefix) {
    if (!event.type.startsWith('order/')) continue;
    const data = objectOf(event.data);
    const clientOrderId = text(data?.['clientOrderId']);
    const status = orderStatusOf(data);
    if (clientOrderId === '' || status === '') continue;
    const mode = data?.['mode'];
    orders.set(clientOrderId, {
      clientOrderId,
      executorId: text(data?.['executorId']),
      accountId: text(data?.['accountId']),
      mode: mode === 'live' || mode === 'testnet' || mode === 'backtest' ? mode : 'paper',
      status,
      qty: typeof data?.['qty'] === 'number' ? String(data['qty']) : '',
      price: typeof data?.['price'] === 'number' ? String(data['price']) : '',
      ...(typeof data?.['instrument'] === 'string' ? { instrument: data['instrument'] } : {}),
      ...(data?.['side'] === 'buy' || data?.['side'] === 'sell' ? { side: data['side'] } : {}),
      time: event.at,
    });
  }
  return [...orders.values()].filter((order) => OPEN_ORDER_STATUSES.has(order.status));
}

function approvalsOf(prefix: readonly ExecutorEvent[]): ApprovalView[] {
  const targets = new Map<string, ActionCall['target']>();
  for (const event of prefix) {
    if (event.type !== 'action/call') continue;
    const data = objectOf(event.data);
    const actionId = text(data?.['actionId']);
    const target = objectOf(data?.['target']);
    if (actionId === '' || target === undefined) continue;
    const textOf = (key: string): string | undefined => (typeof target[key] === 'string' ? target[key] as string : undefined);
    targets.set(actionId, target['kind'] === 'executor'
      && typeof target['executorId'] === 'string' && typeof target['accountId'] === 'string'
      ? {
        kind: 'executor',
        executorId: target['executorId'],
        accountId: target['accountId'],
        ...(textOf('pluginId') === undefined ? {} : { pluginId: textOf('pluginId') }),
        ...(textOf('kindLabel') === undefined ? {} : { kindLabel: textOf('kindLabel') }),
        ...(textOf('mode') === undefined ? {} : { mode: textOf('mode') }),
      }
      : { kind: 'compose' });
  }
  const rows = new Map<string, ApprovalView>();
  for (const event of prefix) {
    const data = objectOf(event.data);
    const approvalId = text(data?.['approvalId']);
    const actionId = text(data?.['actionId']) || approvalId;
    if (approvalId === '') continue;
    if (event.type === 'approval/request') {
      rows.set(approvalId, {
        actionId,
        target: targets.get(actionId) ?? { kind: 'compose' },
        remainingMs: 0,
        policy: text(data?.['policyId']),
        deadline: typeof data?.['dueAt'] === 'number' ? data['dueAt'] : undefined,
      });
      continue;
    }
    const previous = rows.get(approvalId);
    if (previous === undefined) continue;
    if (event.type === 'approval/decided') {
      const outcome = data?.['outcome'] === 'approved' ? 'approved' : 'rejected';
      rows.set(approvalId, {
        ...previous,
        outcome,
        ...(typeof data?.['by'] === 'string' ? { decidedBy: data['by'], decisionSource: data['by'] as string } : {}),
        remainingMs: 0,
      });
    }
    if (event.type === 'approval/withdrawn') {
      rows.set(approvalId, { ...previous, outcome: 'rejected', decisionSource: 'withdrawn', remainingMs: 0 });
    }
  }
  return [...rows.values()].filter((approval) => approval.outcome === undefined);
}

function openTurnOf(turns: readonly ExecutorTurnView[], prefix: readonly ExecutorEvent[], asOfSeq: number): ExecutorOpenTurnBaseline | null {
  const open = [...turns].reverse().find((turn) => turn.status === 'open');
  if (open === undefined) return null;
  const actionKeys: string[] = [];
  for (const event of prefix) {
    if (event.type !== 'action/call' || event.seq < open.turnSeq) continue;
    const data = objectOf(event.data) ?? {};
    const actionId = text(data['actionId']);
    actionKeys.push(`action:${actionId === '' ? `seq:${event.seq}` : actionId}`);
  }
  return {
    turn: open.turn,
    tickSeq: open.tickSeq,
    anchorSeq: open.anchorSeq,
    turnSeq: open.turnSeq,
    processStartSeq: open.turnSeq,
    stepKeys: [],
    actionKeys,
    lastSeq: asOfSeq,
  };
}

function openActionsOf(prefix: readonly ExecutorEvent[]): ExecutorActionBaseline[] {
  const results = new Set<string>();
  for (const event of prefix) {
    if (event.type !== 'action/result' && event.type !== 'action/rejected') continue;
    const actionId = text(objectOf(event.data)?.['actionId']);
    if (actionId !== '') results.add(actionId);
  }
  const open: ExecutorActionBaseline[] = [];
  for (const event of prefix) {
    if (event.type !== 'action/call') continue;
    const data = objectOf(event.data) ?? {};
    const actionId = text(data['actionId']);
    if (actionId === '' || results.has(actionId)) continue;
    const target = objectOf(data['target']);
    if (target === undefined) continue;
    open.push({
      actionId,
      name: text(data['name']),
      actor: text(data['actor']) as ActionCall['actor'],
      admission: text(data['admission']) as ActionCall['admission'],
      target: target['kind'] === 'executor'
        && typeof target['executorId'] === 'string' && typeof target['accountId'] === 'string'
        ? { kind: 'executor', executorId: target['executorId'], accountId: target['accountId'] }
        : { kind: 'compose' },
      seq: event.seq,
      time: event.at,
    });
  }
  return open;
}

/** 页首 baseline：把 `asOfSeq` 之前的日志折成 chat 渲染需要的最小状态。 */
export function buildExecutorChatBaseline(
  events: readonly ExecutorEvent[],
  asOfSeq: number,
): ExecutorChatBaseline {
  const prefix = events.filter((event) => event.seq <= asOfSeq);
  const turns = turnsOf(prefix);
  return {
    projectionAsOfSeq: asOfSeq,
    turns,
    openTurn: openTurnOf(turns, prefix, asOfSeq),
    openActions: openActionsOf(prefix),
    openOrders: openOrdersOf(prefix),
    activeApprovals: approvalsOf(prefix),
  };
}

/** 增量帧：在已有 baseline 上并入新事件。 */
export function extendExecutorChatBaseline(
  base: ExecutorChatBaseline,
  events: readonly ExecutorEvent[],
  asOfSeq: number,
): ExecutorChatBaseline {
  const merged = [...events];
  const turns = turnsOf(merged);
  return {
    ...base,
    projectionAsOfSeq: asOfSeq,
    turns,
    openTurn: openTurnOf(turns, merged, asOfSeq),
    openActions: openActionsOf(merged),
    openOrders: openOrdersOf(merged),
    activeApprovals: approvalsOf(merged),
  };
}
