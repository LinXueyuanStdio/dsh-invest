import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { SessionLifecycleError } from './errors.ts';

export type ExecutorSessionState = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed';

export const EXECUTOR_SESSION_TRANSITIONS: Readonly<Record<ExecutorSessionState, readonly ExecutorSessionState[]>> = {
  created: ['created', 'running', 'stopped', 'failed'],
  running: ['running', 'paused', 'interrupted', 'stopped', 'failed'],
  paused: ['running', 'stopped', 'failed'],
  interrupted: ['running', 'stopped', 'failed'],
  failed: ['stopped'],
  stopped: [],
};

const STATE_EVENT: Readonly<Record<string, ExecutorSessionState>> = {
  'session/created': 'created',
  'session/running': 'running',
  'session/paused': 'paused',
  'session/stopped': 'stopped',
  'session/interrupted': 'interrupted',
  'session/failed': 'failed',
};

/** 该事件是否是六个状态事件之一；session/policy 不算。 */
export function isSessionStateEvent(type: string): boolean {
  return type in STATE_EVENT;
}

/** 合法转换返回新状态，非法/非状态事件返回 undefined。 */
export function stateAfter(state: ExecutorSessionState, type: string): ExecutorSessionState | undefined {
  const target = STATE_EVENT[type];
  if (target === undefined) return undefined;
  return EXECUTOR_SESSION_TRANSITIONS[state].includes(target) ? target : undefined;
}

/** 从日志折叠状态；非法转换是损坏日志，必须抛错。 */
export function reduceExecutorSessionState(events: readonly ExecutorEvent[]): ExecutorSessionState {
  let state: ExecutorSessionState = 'created';
  for (const event of events) {
    if (!isSessionStateEvent(event.type)) continue;
    const target = stateAfter(state, event.type);
    if (target === undefined) {
      throw new SessionLifecycleError(
        'invalid-transition',
        `seq ${String(event.seq)} cannot move ${state} -> ${event.type}`,
      );
    }
    state = target;
  }
  return state;
}
