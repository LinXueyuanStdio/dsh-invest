/**
 * v2 投影的派生视图类型。
 *
 * 这里不复制 v2 事件载荷的形状，只保留读侧真的会用到的字段：事件省略的可选字段
 * 在投影里也保持可选，跨事件的合并规则属于 `snapshot.ts`。状态类型直接复用
 * `dsh-invest-executor-session` 的 v2 状态机，避免两套取值漂移。
 *
 * @module dsh-invest-executor-session-projection/v2/types
 */

import type { ExecutorSessionStateV2 } from 'dsh-invest-executor-session';

export type { ExecutorSessionStateV2 };

export type OrderStatusV2 =
  | 'intent'
  | 'ack'
  | 'partial'
  | 'filled'
  | 'canceled'
  | 'rejected'
  | 'unknown'
  | 'adopted';

export type ModeV2 = 'paper' | 'live' | 'testnet' | 'backtest';
export type OrderKindV2 = 'standard' | 'protective';
export type OrderSideV2 = 'buy' | 'sell';
export type OrderTypeV2 = 'market' | 'limit';
export type OrderSourceV2 = 'session' | 'external' | 'reconciled';

export type ApprovalStatusV2 = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type ApprovalDeciderV2 = 'policy' | 'human' | 'timeout';
export type ReconcileDecisionV2 = 'adopt' | 'ignore' | 'halt' | 'escalate';
export type ReconcileStatusV2 = 'drift' | 'resolved';
export type InjectStatusV2 = 'prepared' | 'sent' | 'delivered' | 'failed';

/** 订阅由 `action/call subscribe` 开、accepted result 落成 open；没有独立事件。 */
export interface SubscriptionV2 {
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

export interface ApprovalV2 {
  readonly approvalId: string;
  readonly actionId: string;
  readonly policyId: string;
  readonly dueAt: number;
  readonly status: ApprovalStatusV2;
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

export interface ReconcileV2 {
  readonly driftId: string;
  readonly status: ReconcileStatusV2;
  readonly decision: ReconcileDecisionV2;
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
export interface OrderV2 {
  readonly clientOrderId: string;
  readonly status: OrderStatusV2;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly mode?: ModeV2;
  readonly orderId?: string;
  readonly venueOrderId?: string;
  readonly qty?: number;
  readonly price?: number;
  readonly kind?: OrderKindV2;
  readonly instrument?: string;
  readonly side?: OrderSideV2;
  readonly orderType?: OrderTypeV2;
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly filledQty?: number;
  readonly source?: OrderSourceV2;
  readonly asOfSeq: number;
}

export interface FillV2 {
  readonly fillId: string;
  /** venue 单号；只有恰好等于某订单的 clientOrderId 时才归到那张订单。 */
  readonly orderId: string;
  readonly qty: number;
  readonly price: number;
  readonly source: OrderSourceV2;
  readonly fee?: number;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly mode?: ModeV2;
  readonly asOfSeq: number;
}

/** book/snapshot 只认交易所原话；持仓/余额是不透明 JSON。 */
export interface BookV2 {
  readonly executorId: string;
  readonly accountId: string;
  readonly source: 'venue';
  readonly positions?: unknown;
  readonly balances?: unknown;
  readonly at?: number;
  readonly asOfSeq: number;
}

export interface InjectSourceV2 {
  readonly kind: string;
  readonly key: string;
  readonly at?: number;
}

export interface InjectV2 {
  readonly injectionId: string;
  readonly subscriptionId: string;
  readonly agentSessionId: string;
  readonly source: InjectSourceV2;
  readonly messageId: string;
  readonly digest: string;
  readonly text: string;
  readonly status: InjectStatusV2;
  readonly agentSeq?: number;
  readonly reason?: string;
  readonly preparedAt: number;
  readonly asOfSeq: number;
}

export interface ExecutorSessionSnapshotV2 {
  readonly asOfSeq: number;
  readonly state: ExecutorSessionStateV2;
  readonly title?: string;
  /** 当前仍打开的 agent session；只由 link/agent-opened|closed 改。 */
  readonly agents: readonly string[];
  readonly subscriptions: readonly SubscriptionV2[];
  readonly approvals: readonly ApprovalV2[];
  readonly reconcile: readonly ReconcileV2[];
  readonly orders: Readonly<Record<string, OrderV2>>;
  readonly fills: Readonly<Record<string, FillV2>>;
  readonly book?: BookV2;
  readonly injects: readonly InjectV2[];
}
