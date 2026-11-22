/** Stable conversation nodes derived from the executor journal. */
import type { ActivityEventView, ExecutorTurnView } from 'dsh-invest-executor-api';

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
  readonly anchorSeq: number;
  readonly lastSeq: number;
  readonly time: number;
  readonly turn?: number;
  readonly step?: number;
  readonly events: readonly ActivityEventView[];
}

/** Build input shared by the node store and the group definition. */
export interface ExecutorNodeBuildInput {
  readonly activity: readonly ActivityEventView[];
  readonly turns: readonly ExecutorTurnView[];
}
