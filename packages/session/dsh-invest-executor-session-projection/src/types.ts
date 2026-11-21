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
