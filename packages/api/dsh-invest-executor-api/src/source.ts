import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { reduceExecutorSessionState, type ExecutorSessionState } from 'dsh-invest-executor-session';
import { latestTitle } from 'dsh-invest-executor-session-title';
import type { ExecutorSessionStatus } from './view.ts';

export interface ExecutorSessionRecord {
  readonly id: string;
  readonly header: ExecutorSessionHeader;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>;
  /**
   * 日志当前末尾 seq。给它，snapshot / eventStream 才能按 id + lastSeq 复用上一次的
   * 全量读取与 fold；缺席时退回每次重读。
   */
  lastSeq?(): number;
}

export interface ExecutorSessionSource {
  get(executorSessionId: string): Promise<ExecutorSessionRecord | undefined>;
}

export function foldStatus(events: readonly ExecutorEvent[]): ExecutorSessionStatus {
  const state: ExecutorSessionState = reduceExecutorSessionState(events);
  return state;
}

export function foldTitle(events: readonly ExecutorEvent[]): string {
  return latestTitle(events)?.title ?? '';
}
