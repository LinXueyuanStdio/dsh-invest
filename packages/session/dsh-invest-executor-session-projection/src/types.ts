import type { ActionTarget, ClockSchedule, ClockTickCause } from 'dsh-invest-executor-session-format';

export type { ActionTarget, ClockSchedule, ClockTickCause };

export type InboxStatus = 'pending' | 'claimed' | 'settled';
export type InboxResult = 'accepted' | 'rejected' | 'unknown';
export type InboxActor = 'human' | 'agent' | 'loop' | 'automation';
export type InboxAdmission = 'immediate' | 'next-step' | 'next-turn' | 'inject';

export interface InboxItem {
  readonly actionId: string;
  readonly name: string;
  readonly target: ActionTarget;
  readonly actor: InboxActor;
  readonly admission: InboxAdmission;
  readonly args: unknown;
  readonly rationale?: string;
  readonly agentSessionId?: string;
  readonly status: InboxStatus;
  readonly result?: InboxResult;
  readonly seq: number;
  readonly time: number;
}

export interface InboxProjectionState {
  readonly items: readonly InboxItem[];
  readonly byExecutor: Readonly<Record<string, readonly InboxItem[]>>;
  readonly compose: readonly InboxItem[];
}

export type ClockStatus = 'idle' | 'running' | 'stopped';

export interface ClockProjectionState {
  readonly status: ClockStatus;
  readonly schedule: ClockSchedule | null;
  readonly nextAt: number | null;
  readonly lastTickAt: number | null;
  readonly lastCause: ClockTickCause | null;
  readonly coalescedCount: number;
  readonly barCount: number;
  readonly asOfSeq: number;
}

export type OrderStatus = 'intent' | 'submitted' | 'ack' | 'partial' | 'filled' | 'canceled' | 'rejected' | 'expired' | 'unknown' | 'reconciled';

export interface ReconcileDiff {
  readonly field: string;
  readonly local: string;
  readonly external: string;
}

export interface OrderState {
  readonly clientOrderId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly status: OrderStatus;
  readonly qty: number;
  readonly price: number;
  readonly filledQty: number;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly orderType?: 'market' | 'limit';
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly venueOrderId?: string;
  readonly diff: readonly ReconcileDiff[];
  readonly asOfSeq: number;
}

export interface FillState {
  readonly fillId: string;
  readonly clientOrderId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  readonly fee: number;
  readonly source: 'session' | 'external' | 'reconciled';
  readonly asOfSeq: number;
}

export interface PositionState {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly instrument: string;
  readonly qty: number;
  readonly avg: number;
  readonly source: 'fill' | 'snapshot';
  readonly asOfSeq: number;
}

export interface OrderIntent {
  readonly instrument: string;
  readonly side: 'buy' | 'sell';
}

export interface TradeProjectionState {
  readonly intents: Readonly<Record<string, OrderIntent>>;
  readonly orders: Readonly<Record<string, OrderState>>;
  readonly fills: Readonly<Record<string, FillState>>;
  readonly positions: Readonly<Record<string, PositionState>>;
}

export interface ApprovalState {
  readonly actionId: string;
  readonly target: ActionTarget;
  readonly name: string;
  readonly actor: InboxActor;
  readonly admission: InboxAdmission;
  readonly policy: string;
  readonly deadline: number;
  readonly status: 'pending' | 'decided';
  readonly outcome?: 'approved' | 'rejected' | 'timeout';
  readonly decidedBy?: string;
  readonly decidedAt?: number;
  readonly decisionSource?: 'human' | 'agent' | 'timeout' | 'policy';
  readonly seq: number;
}

export interface ReconcileState {
  readonly key: string;
  readonly status: 'started' | 'drift' | 'assigned' | 'resolved' | 'finished' | 'failed';
  readonly executorId: string;
  readonly accountId: string;
  readonly instrument?: string;
  readonly diff: readonly ReconcileDiff[];
  readonly source?: string;
  readonly severity?: string;
  readonly requiresAgent?: boolean;
  readonly taskId?: string;
  readonly resolvedBy?: string;
  readonly asOfSeq: number;
}

export interface AccountState {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly venue: string;
  readonly currency: string;
  readonly equity: number;
  readonly cash: number;
  readonly balances: Readonly<Record<string, number>>;
  readonly asOfSeq: number;
}

export interface PortfolioSlice {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly venue: string;
  readonly currency: string;
  readonly equity: number;
  readonly cash: number;
  readonly balances: Readonly<Record<string, number>>;
  readonly openOrders: number;
  readonly pendingApprovals: number;
}

export interface PortfolioState {
  readonly asOfSeq: number;
  readonly currency: string;
  readonly equity: number;
  readonly mixedCurrency: boolean;
  readonly totals: Readonly<Record<string, number>>;
  readonly slices: readonly PortfolioSlice[];
}

export interface SubscriptionState {
  readonly subscriptionId: string;
  readonly agentSessionId: string;
  readonly kind: string;
  readonly key: unknown;
  readonly openedAt: number;
  readonly closedAt?: number;
}
