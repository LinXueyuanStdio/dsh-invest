import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionSnapshot } from 'dsh-invest-executor-session-projection';
import type {
  ProjectedAccount, ProjectedApproval, ProjectedFill, ProjectedOrder, ProjectedPosition,
  ProjectedReconcile, ProjectedSession,
} from './view.ts';

export function decimalString(value: number | undefined): string {
  return Number.isFinite(value) ? String(value) : '';
}

export function formatOrderArgs(args: unknown): string | undefined {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const data = args as Record<string, unknown>;
  const head = [data['side'], data['qty'], data['instrument']].filter((part) => typeof part === 'string' && part !== '').join(' ');
  const tail = [data['type'], data['price']].filter((part) => typeof part === 'string' && part !== '').join(' ');
  if (head === '' && tail === '') return undefined;
  return head === '' ? tail : tail === '' ? head : `${head} · ${tail}`;
}

/** plan 05 projection（number/Record）→ wire 形状（string/array）；只做展示映射。 */
export function toProjectedSession(snapshot: ExecutorSessionSnapshot, _header: ExecutorSessionHeader): ProjectedSession {
  const orders: ProjectedOrder[] = Object.values(snapshot.orders).map((order) => ({
    clientOrderId: order.clientOrderId,
    executorId: order.executorId,
    accountId: order.accountId,
    mode: order.mode,
    status: order.status,
    qty: decimalString(order.qty),
    price: decimalString(order.price),
  }));
  const fills: ProjectedFill[] = Object.values(snapshot.fills).map((fill) => ({
    fillId: fill.fillId,
    orderId: fill.clientOrderId,
    executorId: fill.executorId,
    accountId: fill.accountId,
    mode: fill.mode,
    qty: decimalString(fill.qty),
    price: decimalString(fill.price),
    fee: decimalString(fill.fee),
    source: fill.source,
    seq: fill.asOfSeq,
  }));
  const positions: ProjectedPosition[] = Object.values(snapshot.positions).map((position) => ({
    executorId: position.executorId,
    accountId: position.accountId,
    instrument: position.instrument,
    mode: position.mode,
    qty: decimalString(position.qty),
    avg: decimalString(position.avg),
  }));
  const accounts: ProjectedAccount[] = Object.values(snapshot.accounts).map((account) => ({
    executorId: account.executorId,
    accountId: account.accountId,
    mode: account.mode,
    equity: decimalString(account.equity),
    currency: account.currency,
    unrealizedPnl: '',
    exposure: '',
  }));
  const inbox = snapshot.inbox.map((item) => ({
    actionId: item.actionId, name: item.name, target: item.target, status: item.status,
    ...(item.result === undefined ? {} : { result: item.result }),
    actor: item.actor, admission: item.admission, time: item.time,
    ...(item.rationale === undefined ? {} : { rationale: item.rationale }),
  }));
  const approvals: ProjectedApproval[] = snapshot.approvals.map((approval) => {
    const item = snapshot.inbox.find((entry) => entry.actionId === approval.actionId);
    return {
      actionId: approval.actionId,
      target: approval.target,
      deadline: approval.deadline,
      policy: approval.policy,
      order: formatOrderArgs(item?.args) ?? '',
      notional: '',
      reason: item?.rationale ?? '',
      ...(approval.outcome === undefined ? {} : { outcome: approval.outcome }),
      ...(approval.decidedBy === undefined ? {} : { decidedBy: approval.decidedBy }),
      ...(approval.decisionSource === undefined ? {} : { decisionSource: approval.decisionSource }),
    };
  });
  const reconcile: ProjectedReconcile[] = snapshot.reconcile.map((row) => ({
    status: row.status,
    executorId: row.executorId,
    accountId: row.accountId,
    diff: row.diff.map((entry) => ({ field: entry.field, local: entry.local, external: entry.external })),
    ...(row.source === 'session' || row.source === 'external' || row.source === 'reconciled' ? { source: row.source } : {}),
    ...(row.resolvedBy === undefined ? {} : { resolvedBy: row.resolvedBy }),
    seq: row.asOfSeq,
  }));
  const clock = {
    status: snapshot.clock.status,
    ...(snapshot.clock.schedule === null ? {} : { scheduleKind: snapshot.clock.schedule.kind }),
    ...(snapshot.clock.nextAt === null ? {} : { nextAt: snapshot.clock.nextAt }),
    ...(snapshot.clock.lastTickAt === null ? {} : { lastTickAt: snapshot.clock.lastTickAt }),
    ...(snapshot.clock.lastCause === null ? {} : { lastCause: snapshot.clock.lastCause }),
    coalescedCount: snapshot.clock.coalescedCount,
    barCount: snapshot.clock.barCount,
  };
  return {
    asOfSeq: snapshot.asOfSeq,
    clock,
    inbox,
    orders,
    fills,
    positions,
    accounts,
    approvals,
    reconcile,
    portfolio: {
      currency: snapshot.portfolio.mixedCurrency ? 'mixed' : snapshot.portfolio.currency,
      equity: decimalString(snapshot.portfolio.equity),
      unrealizedPnl: '',
      exposure: '',
    },
  };
}
