import type { ActionCall, PendingExecutorEvent, ComposeExecutor } from 'dsh-invest-executor';
import type { ExecutorSessionHandle, ExecutorSessionState } from 'dsh-invest-executor-session';
import type { ExecutorSessionSummary } from 'dsh-invest-executor-session-persistence';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { InboundBar } from 'dsh-invest-executor-loop';

export interface ExecutorSessionRuntime {
  created(handle: ExecutorSessionHandle): Promise<void>;
  opened(handle: ExecutorSessionHandle): Promise<void>;
  onBar(executorSessionId: string, bar: InboundBar): boolean;
  wake(executorSessionId: string): boolean;
  release(executorSessionId: string): Promise<void>;
  readonly size: number;
}

export interface ReconcileReport {
  readonly checked: number;
  readonly drift: number;
  readonly resolved: number;
  readonly failed: number;
}

export interface ExecutorSessionService {
  create(header: ExecutorSessionHeader, options?: { readonly agentSessionId?: string; readonly strategyId?: string }): Promise<ExecutorSessionHandle>;
  createTerminal(header: ExecutorSessionHeader, options?: {
    readonly agentSessionId?: string;
    readonly strategyId?: string;
    readonly title?: string;
    readonly events?: readonly PendingExecutorEvent[];
  }): Promise<ExecutorSessionHandle>;
  list(): Promise<readonly ExecutorSessionSummary[]>;
  inspect(executorSessionId: string, lastSeq?: number): Promise<{ readonly title?: string; readonly status: ExecutorSessionState; readonly strategyId?: string }>;
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>;
  close(executorSessionId: string): Promise<void>;
  dispose(): Promise<void>;
  composeOf(executorSessionId: string): ComposeExecutor | undefined;
  decideApproval(executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected'): boolean | Promise<boolean>;
  setApprovalPolicy(executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): boolean;
  stop(executorSessionId: string): Promise<boolean>;
  reconcile(executorSessionId: string): Promise<ReconcileReport>;
  activeIds(): readonly string[];
  link(executorSessionId: string, agentSessionId: string): Promise<boolean>;
  unlink(executorSessionId: string, agentSessionId?: string): Promise<boolean>;
  listAgents(executorSessionId: string): Promise<readonly string[]>;
  readonly runtime: ExecutorSessionRuntime;
  readonly size: number;
}

export function shouldWakeOnSubmit(admission: ActionCall['admission']): boolean {
  return admission !== 'inject';
}
