import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionSnapshot } from 'dsh-invest-executor-session-projection';
import type {
  ProjectedAccount, ProjectedApproval, ProjectedFill, ProjectedOrder, ProjectedPosition,
  ProjectedReconcile, ProjectedSession,
} from './view.ts';

export function decimalString(value: number | undefined): string {
  return Number.isFinite(value) ? String(value) : '';
}

function formatOrderArgs(args: unknown): string | undefined {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const data = args as Record<string, unknown>;
  const head = [data['side'], data['qty'], data['instrument']].filter((part) => typeof part === 'string' && part !== '').join(' ');
  const tail = [data['type'], data['price']].filter((part) => typeof part === 'string' && part !== '').join(' ');
  if (head === '' && tail === '') return undefined;
  return head === '' ? tail : tail === '' ? head : `${head} · ${tail}`;
}

function argText(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

/**
 * 审批发生在 order/intent 之前，`orders` 里还没有这笔单；从 action/call 的 args
 * 拼一份只读的拟下单 OrderView，让 provider 的 OrderCard 能画它。
 */
function approvalOrderView(
  snapshot: ExecutorSessionSnapshot,
  header: ExecutorSessionHeader,
  approval: ProjectedApproval,
  args: unknown,
): ProjectedOrder | undefined {
  if (approval.target.kind !== 'executor' || args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const data = args as Record<string, unknown>;
  const instrument = argText(data, 'instrument');
  const side = data['side'];
  if (instrument === '' || (side !== 'buy' && side !== 'sell')) return undefined;
  const target = approval.target;
  const executor = header.compose.executors.find((entry) => entry.executorId === target.executorId);
  const mode = executor?.mode ?? 'paper';
  const orderType = data['type'] === 'market' || data['orderType'] === 'market'
    ? 'market'
    : data['type'] === 'limit' || data['orderType'] === 'limit' ? 'limit' : undefined;
  const qty = argText(data, 'qty');
  const price = argText(data, 'price');
  const item = snapshot.inbox.find((entry) => entry.actionId === approval.actionId);
  return {
    clientOrderId: approval.actionId,
    executorId: target.executorId,
    accountId: target.accountId,
    mode,
    status: 'intent',
    qty: qty === '' ? '0' : qty,
    price,
    instrument,
    side,
    ...(orderType === undefined ? {} : { orderType }),
    ...(typeof data['reduceOnly'] === 'boolean' ? { reduceOnly: data['reduceOnly'] } : {}),
    ...(typeof data['leverage'] === 'number' && Number.isFinite(data['leverage']) ? { leverage: data['leverage'] } : {}),
    ...(item?.time === undefined ? {} : { time: item.time }),
  };
}

/** 记录页需要的附加映射：投影只保留 `asOfSeq`，事件时间要由调用方从日志补。 */
export interface ProjectedSessionOptions {
  /**
   * `seq → 事件时间`。缺席时 `time` 保持未定义，绝不拿 `seq` 冒充时间。
   */
  readonly eventTimes?: ReadonlyMap<number, number>;
}

/** plan 05 projection（number/Record）→ wire 形状（string/array）；只做展示映射。 */
export function toProjectedSession(
  snapshot: ExecutorSessionSnapshot,
  header: ExecutorSessionHeader,
  options: ProjectedSessionOptions = {},
): ProjectedSession {
  const timeOf = (seq: number): number | undefined => options.eventTimes?.get(seq);
  const orders: ProjectedOrder[] = Object.values(snapshot.orders).map((order) => {
    const time = timeOf(order.asOfSeq);
    return {
      clientOrderId: order.clientOrderId,
      executorId: order.executorId,
      accountId: order.accountId,
      mode: order.mode,
      status: order.status,
      qty: decimalString(order.qty),
      price: decimalString(order.price),
      ...(order.filledQty === 0 ? {} : { filledQty: decimalString(order.filledQty) }),
      ...(order.venueOrderId === undefined ? {} : { venueOrderId: order.venueOrderId }),
      ...(order.instrument === undefined ? {} : { instrument: order.instrument }),
      ...(order.side === undefined ? {} : { side: order.side }),
      ...(order.orderType === undefined ? {} : { orderType: order.orderType }),
      ...(order.reduceOnly === undefined ? {} : { reduceOnly: order.reduceOnly }),
      ...(order.leverage === undefined ? {} : { leverage: order.leverage }),
      ...(time === undefined ? {} : { time }),
    };
  });
  const fills: ProjectedFill[] = Object.values(snapshot.fills).map((fill) => {
    const time = timeOf(fill.asOfSeq);
    return {
      fillId: fill.fillId,
      orderId: fill.clientOrderId,
      executorId: fill.executorId,
      accountId: fill.accountId,
      mode: fill.mode,
      qty: decimalString(fill.qty),
      price: decimalString(fill.price),
      fee: decimalString(fill.fee),
      ...(fill.instrument === undefined ? {} : { instrument: fill.instrument }),
      ...(fill.side === undefined ? {} : { side: fill.side }),
      source: fill.source,
      seq: fill.asOfSeq,
      ...(time === undefined ? {} : { time }),
    };
  });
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
    const orderView = approvalOrderView(snapshot, header, approval, item?.args);
    return {
      actionId: approval.actionId,
      target: approval.target,
      deadline: approval.deadline,
      policy: approval.policy,
      order: formatOrderArgs(item?.args) ?? '',
      ...(orderView === undefined ? {} : { orderView }),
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
    ...(snapshot.clock.schedule === null ? {} : { schedule: snapshot.clock.schedule }),
    ...(snapshot.clock.nextAt === null ? {} : { nextAt: snapshot.clock.nextAt }),
    ...(snapshot.clock.lastTickAt === null ? {} : { lastTickAt: snapshot.clock.lastTickAt }),
    ...(snapshot.clock.lastCause === null ? {} : { lastCause: snapshot.clock.lastCause }),
    coalescedCount: snapshot.clock.coalescedCount,
    barCount: snapshot.clock.barCount,
  };
  return {
    asOfSeq: snapshot.asOfSeq,
    link: {
      status: snapshot.link.status,
      ...(snapshot.link.sessionId === undefined ? {} : { sessionId: snapshot.link.sessionId }),
    },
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
