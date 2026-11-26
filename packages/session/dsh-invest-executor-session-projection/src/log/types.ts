/**
 * v2 投影的派生视图类型。
 *
 * 这里不复制 v2 事件载荷的形状，只保留读侧真的会用到的字段：事件省略的可选字段
 * 在投影里也保持可选，跨事件的合并规则属于 `snapshot.ts`。状态类型直接复用
 * `dsh-invest-executor-session` 的 v2 状态机，避免两套取值漂移。
 *
 * @module dsh-invest-executor-session-projection/v2/types
 */

import type { ExecutorSessionStateLog } from 'dsh-invest-executor-session';

export type { ExecutorSessionStateLog };

export type OrderStatusLog =
  | 'intent'
  | 'ack'
  | 'partial'
  | 'filled'
  | 'canceled'
  | 'rejected'
  | 'unknown'
  | 'adopted';

export type ModeLog = 'paper' | 'live' | 'testnet' | 'backtest';
export type OrderKindLog = 'standard' | 'protective';
export type OrderSideLog = 'buy' | 'sell';
export type OrderTypeLog = 'market' | 'limit';
export type OrderSourceLog = 'session' | 'external' | 'reconciled';

export type ApprovalStatusLog = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type ApprovalDeciderLog = 'policy' | 'human' | 'timeout';
export type ReconcileDecisionLog = 'adopt' | 'ignore' | 'halt' | 'escalate';
export type ReconcileStatusLog = 'drift' | 'resolved';
export type InjectStatusLog = 'prepared' | 'sent' | 'delivered' | 'failed';

/** 订阅由 `action/call subscribe` 开、accepted result 落成 open；没有独立事件。 */
export interface SubscriptionLog {
  readonly actionId: string;
  /** accepted result 才带；pending 行没有。 */
  readonly subscriptionId?: string;
  readonly agentSessionId: string;
  readonly kind: string;
  readonly key: unknown;
  readonly status: 'pending' | 'open' | 'closed';
  readonly requestedAt: number;
  readonly openedAt?: number;
  readonly closedAt?: number;
  readonly asOfSeq: number;
}

export interface ApprovalLog {
  readonly approvalId: string;
  readonly actionId: string;
  readonly policyId: string;
  readonly dueAt: number;
  readonly status: ApprovalStatusLog;
  readonly outcome?: 'approved' | 'rejected';
  /** decided 是枚举、withdrawn 是自由文本，两者都落在这里。 */
  readonly by?: string;
  readonly policyVersion?: number;
  readonly reason?: string;
  readonly requestedAt: number;
  /** decided/withdrawn 事件的 at；还停在 pending 时没有。 */
  readonly closedAt?: number;
  readonly asOfSeq: number;
}

export interface ReconcileLog {
  readonly driftId: string;
  readonly status: ReconcileStatusLog;
  readonly decision: ReconcileDecisionLog;
  readonly policyId: string;
  readonly class?: string;
  readonly field?: string;
  readonly local?: unknown;
  readonly venue?: unknown;
  readonly instrument?: string;
  readonly severity?: string;
  readonly resolvedBy?: string;
  readonly resultingSeqs?: readonly number[];
  readonly outstanding?: boolean;
  readonly asOfSeq: number;
}

/** order/* 八个状态共用一个形状：后到的事件只覆盖它自己带的字段。 */
export interface OrderLog {
  readonly clientOrderId: string;
  readonly status: OrderStatusLog;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly mode?: ModeLog;
  readonly orderId?: string;
  readonly venueOrderId?: string;
  readonly qty?: number;
  readonly price?: number;
  readonly kind?: OrderKindLog;
  readonly instrument?: string;
  readonly side?: OrderSideLog;
  readonly orderType?: OrderTypeLog;
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly filledQty?: number;
  readonly source?: OrderSourceLog;
  readonly asOfSeq: number;
}

export interface FillLog {
  readonly fillId: string;
  /** venue 单号；只有恰好等于某订单的 clientOrderId 时才归到那张订单。 */
  readonly orderId: string;
  readonly qty: number;
  readonly price: number;
  readonly source: OrderSourceLog;
  readonly fee?: number;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly mode?: ModeLog;
  readonly asOfSeq: number;
}

/** book/snapshot 只认交易所原话；持仓/余额是不透明 JSON。 */
export interface BookLog {
  readonly executorId: string;
  readonly accountId: string;
  readonly source: 'venue';
  readonly positions?: unknown;
  readonly balances?: unknown;
  readonly at?: number;
  readonly asOfSeq: number;
}

export interface InjectSourceLog {
  readonly kind: string;
  readonly key: string;
  readonly at?: number;
}

export interface InjectLog {
  readonly injectionId: string;
  readonly subscriptionId: string;
  readonly agentSessionId: string;
  readonly source: InjectSourceLog;
  readonly messageId: string;
  readonly digest: string;
  readonly text: string;
  readonly status: InjectStatusLog;
  readonly agentSeq?: number;
  readonly reason?: string;
  readonly preparedAt: number;
  readonly asOfSeq: number;
}

export interface ExecutorSessionSnapshotLog {
  readonly asOfSeq: number;
  readonly state: ExecutorSessionStateLog;
  readonly title?: string;
  /** 当前仍打开的 agent session；只由 link/agent-opened|closed 改。 */
  readonly agents: readonly string[];
  readonly subscriptions: readonly SubscriptionLog[];
  readonly approvals: readonly ApprovalLog[];
  readonly reconcile: readonly ReconcileLog[];
  readonly orders: Readonly<Record<string, OrderLog>>;
  readonly fills: Readonly<Record<string, FillLog>>;
  readonly book?: BookLog;
  readonly injects: readonly InjectLog[];
}
