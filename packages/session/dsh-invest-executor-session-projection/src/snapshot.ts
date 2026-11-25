import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type {
  AccountState,
  ApprovalState,
  ClockProjectionState,
  FillState,
  InboxItem,
  OrderState,
  PortfolioState,
  PositionState,
  ReconcileState,
  SubscriptionState,
} from './types.ts';
import { ProjectionError } from './projection.ts';
import { projectInbox } from './inbox.ts';
import { projectTrades } from './trades.ts';
import { buildPortfolio, projectAccounts } from './accounts.ts';
import { projectApprovals } from './approvals.ts';
import { projectReconcile } from './reconcile.ts';
import { projectClock } from './clock.ts';
import { projectLink, type LinkProjectionState } from './link.ts';
import { projectSubscriptions } from './subscriptions.ts';

export interface ExecutorSessionSnapshot {
  readonly asOfSeq: number;
  readonly clock: ClockProjectionState;
  readonly inbox: readonly InboxItem[];
  readonly orders: Readonly<Record<string, OrderState>>;
  readonly fills: Readonly<Record<string, FillState>>;
  readonly positions: Readonly<Record<string, PositionState>>;
  readonly accounts: Readonly<Record<string, AccountState>>;
  readonly approvals: readonly ApprovalState[];
  readonly reconcile: readonly ReconcileState[];
  readonly link: LinkProjectionState;
  readonly subscriptions: readonly SubscriptionState[];
  readonly portfolio: PortfolioState;
}

/** 一次有序投影；seq 必须严格递增，空日志得到 idle 快照。 */
export function projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot {
  let previous = 0;
  for (const event of events) {
    if (event.seq <= previous) {
      throw new ProjectionError('unknown', `event seq ${String(event.seq)} is not strictly greater than ${String(previous)}`);
    }
    previous = event.seq;
  }
  const accounts = projectAccounts(events);
  const approvals = projectApprovals(events);
  const trades = projectTrades(events);
  return {
    asOfSeq: events.at(-1)?.seq ?? 0,
    clock: projectClock(events),
    inbox: projectInbox(events).items,
    orders: trades.orders,
    fills: trades.fills,
    positions: trades.positions,
    accounts: accounts.accounts,
    approvals,
    reconcile: projectReconcile(events),
    link: projectLink(events),
    subscriptions: projectSubscriptions(events),
    portfolio: buildPortfolio({ accounts: accounts.accounts, orders: trades.orders, approvals }),
  };
}
