/** Stable conversation nodes derived from the executor journal. */
import type { AccountView, ActivityEventView, ApprovalView, ClockView, ExecutorChatBaseline, ExecutorSessionStatus, ExecutorTurnView } from 'dsh-invest-executor-api';

export type ExecutorChatNodeKind =
  | 'clock-tick'
  | 'turn-process'
  | 'step'
  | 'action'
  | 'order'
  | 'fill'
  | 'approval'
  | 'account'
  | 'reconcile'
  | 'system'
  | 'error';

/** One keyed conversation node; lifecycle events are retained in source order. */
export interface ExecutorChatNode {
  readonly key: string;
  readonly kind: ExecutorChatNodeKind;
  readonly source: 'activity' | 'projection';
  readonly anchorSeq: number;
  readonly lastSeq: number;
  readonly time: number;
  readonly turn?: number;
  readonly step?: number;
  readonly events: readonly ActivityEventView[];
  /** Present only for a projection-backed Node. */
  readonly projection?: ExecutorProjectionNode;
}

export type ExecutorProjectionNode =
  | { readonly kind: 'session'; readonly executorSessionId: string; readonly status: ExecutorSessionStatus; readonly clock: ClockView }
  | { readonly kind: 'approval'; readonly approval: ApprovalView }
  | { readonly kind: 'account'; readonly account: AccountView };

export interface ExecutorProjectionInput {
  readonly executorSessionId: string;
  readonly status: ExecutorSessionStatus;
  readonly clock: ClockView;
  readonly approvals: readonly ApprovalView[];
  readonly accounts: readonly AccountView[];
  readonly activity: readonly ActivityEventView[];
  readonly baseline?: ExecutorChatBaseline;
}

/** Build input shared by the node store and the group definition. */
export interface ExecutorNodeBuildInput {
  readonly activity: readonly ActivityEventView[];
  readonly turns: readonly ExecutorTurnView[];
}
