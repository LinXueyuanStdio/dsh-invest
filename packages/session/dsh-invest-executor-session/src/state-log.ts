import type { ExecutorEventLog } from 'dsh-invest-executor-session-format';
import { SessionLifecycleError } from './errors.ts';

/** v2 只有四个状态；没有 paused/interrupted，stopped 与 failed 都是终态。 */
export type ExecutorSessionStateLog = 'created' | 'running' | 'stopped' | 'failed';

export const EXECUTOR_SESSION_TRANSITIONS_Log: Readonly<
  Record<ExecutorSessionStateLog, readonly ExecutorSessionStateLog[]>
> = {
  // created -> created：日志首条就是 session/created，折叠从 created 起步。
  created: ['created', 'running'],
  running: ['stopped', 'failed'],
  stopped: [],
  failed: [],
};

/** v2 session 组的五个 type；recovered 不改变状态，但仍归状态机管。 */
const SESSION_EVENT_Log: Readonly<Record<string, ExecutorSessionStateLog | null>> = {
  'session/created': 'created',
  'session/started': 'running',
  'session/stopped': 'stopped',
  'session/failed': 'failed',
  'session/recovered': null,
};

/** 该事件是否改变状态；session/recovered 返回 false。 */
export function isSessionStateEventLog(type: string): boolean {
  return Object.hasOwn(SESSION_EVENT_Log, type) && SESSION_EVENT_Log[type] !== null;
}

/** session/recovered 只在 running 时合法：只有被接管的会话才谈得上恢复。 */
export function isRecoveredEventLog(type: string): boolean {
  return type === 'session/recovered';
}

/** stopped 与 failed 都不可再迁移。 */
export function isTerminalSessionStateLog(state: ExecutorSessionStateLog): boolean {
  return state === 'stopped' || state === 'failed';
}

/** 合法转换返回新状态，非法/非状态事件返回 undefined。 */
export function stateAfterLog(state: ExecutorSessionStateLog, type: string): ExecutorSessionStateLog | undefined {
  if (!isSessionStateEventLog(type)) return undefined;
  const target = SESSION_EVENT_Log[type] as ExecutorSessionStateLog;
  return EXECUTOR_SESSION_TRANSITIONS_Log[state].includes(target) ? target : undefined;
}

function invalidTransition(event: ExecutorEventLog, detail: string): never {
  throw new SessionLifecycleError('invalid-transition', `seq ${String(event.seq)} ${detail}`);
}

/**
 * 推进状态：状态事件走转换表；recovered 只在 running 合法；
 * 终态之后只有 title 能改；未知的 session/* 是损坏日志（v2 的 session 组只有五个 type）。
 */
export function advanceExecutorSessionStateLog(
  state: ExecutorSessionStateLog,
  events: readonly ExecutorEventLog[],
): ExecutorSessionStateLog {
  let next = state;
  for (const event of events) {
    if (isSessionStateEventLog(event.type)) {
      const target = stateAfterLog(next, event.type);
      if (target === undefined) invalidTransition(event, `cannot move ${next} -> ${event.type}`);
      next = target;
      continue;
    }
    if (isRecoveredEventLog(event.type)) {
      if (next !== 'running') invalidTransition(event, `cannot recover from ${next}`);
      continue;
    }
    if (isTerminalSessionStateLog(next) && event.type !== 'title/title') {
      invalidTransition(event, `cannot append ${event.type} after ${next}`);
    }
    if (Object.hasOwn(SESSION_EVENT_Log, event.type)) continue;
    if (event.type.startsWith('session/')) invalidTransition(event, `has unknown session event ${event.type}`);
  }
  return next;
}

/** 从日志折叠状态；非法转换是损坏日志，必须抛错。 */
export function reduceExecutorSessionStateLog(events: readonly ExecutorEventLog[]): ExecutorSessionStateLog {
  return advanceExecutorSessionStateLog('created', events);
}
