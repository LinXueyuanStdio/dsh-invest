import type { ExecutorEventV2 } from 'dsh-invest-executor-session-format';
import { SessionLifecycleError } from './errors.ts';

/** v2 只有四个状态；没有 paused/interrupted，stopped 与 failed 都是终态。 */
export type ExecutorSessionStateV2 = 'created' | 'running' | 'stopped' | 'failed';

export const EXECUTOR_SESSION_TRANSITIONS_V2: Readonly<
  Record<ExecutorSessionStateV2, readonly ExecutorSessionStateV2[]>
> = {
  // created -> created：日志首条就是 session/created，折叠从 created 起步。
  created: ['created', 'running'],
  running: ['stopped', 'failed'],
  stopped: [],
  failed: [],
};

/** v2 session 组的五个 type；recovered 不改变状态，但仍归状态机管。 */
const SESSION_EVENT_V2: Readonly<Record<string, ExecutorSessionStateV2 | null>> = {
  'session/created': 'created',
  'session/started': 'running',
  'session/stopped': 'stopped',
  'session/failed': 'failed',
  'session/recovered': null,
};

/** 该事件是否改变状态；session/recovered 返回 false。 */
export function isSessionStateEventV2(type: string): boolean {
  return Object.hasOwn(SESSION_EVENT_V2, type) && SESSION_EVENT_V2[type] !== null;
}

/** session/recovered 只在 running 时合法：只有被接管的会话才谈得上恢复。 */
export function isRecoveredEventV2(type: string): boolean {
  return type === 'session/recovered';
}

/** stopped 与 failed 都不可再迁移。 */
export function isTerminalSessionStateV2(state: ExecutorSessionStateV2): boolean {
  return state === 'stopped' || state === 'failed';
}

/** 合法转换返回新状态，非法/非状态事件返回 undefined。 */
export function stateAfterV2(state: ExecutorSessionStateV2, type: string): ExecutorSessionStateV2 | undefined {
  if (!isSessionStateEventV2(type)) return undefined;
  const target = SESSION_EVENT_V2[type] as ExecutorSessionStateV2;
  return EXECUTOR_SESSION_TRANSITIONS_V2[state].includes(target) ? target : undefined;
}

function invalidTransition(event: ExecutorEventV2, detail: string): never {
  throw new SessionLifecycleError('invalid-transition', `seq ${String(event.seq)} ${detail}`);
}

/**
 * 推进状态：状态事件走转换表；recovered 只在 running 合法；
 * 终态之后只有 title 能改；未知的 session/* 是损坏日志（v2 的 session 组只有五个 type）。
 */
export function advanceExecutorSessionStateV2(
  state: ExecutorSessionStateV2,
  events: readonly ExecutorEventV2[],
): ExecutorSessionStateV2 {
  let next = state;
  for (const event of events) {
    if (isSessionStateEventV2(event.type)) {
      const target = stateAfterV2(next, event.type);
      if (target === undefined) invalidTransition(event, `cannot move ${next} -> ${event.type}`);
      next = target;
      continue;
    }
    if (isRecoveredEventV2(event.type)) {
      if (next !== 'running') invalidTransition(event, `cannot recover from ${next}`);
      continue;
    }
    if (isTerminalSessionStateV2(next) && event.type !== 'title/title') {
      invalidTransition(event, `cannot append ${event.type} after ${next}`);
    }
    if (Object.hasOwn(SESSION_EVENT_V2, event.type)) continue;
    if (event.type.startsWith('session/')) invalidTransition(event, `has unknown session event ${event.type}`);
  }
  return next;
}

/** 从日志折叠状态；非法转换是损坏日志，必须抛错。 */
export function reduceExecutorSessionStateV2(events: readonly ExecutorEventV2[]): ExecutorSessionStateV2 {
  return advanceExecutorSessionStateV2('created', events);
}
