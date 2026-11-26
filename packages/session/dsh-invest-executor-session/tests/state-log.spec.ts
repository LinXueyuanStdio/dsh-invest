import { expect, test } from 'vitest';
import type { ExecutorEventLog } from 'dsh-invest-executor-session-format';
import {
  EXECUTOR_SESSION_TRANSITIONS_Log,
  isSessionStateEventLog,
  reduceExecutorSessionStateLog,
  stateAfterLog,
} from '../src/state-log.ts';

const ev = (type: string, seq = 1): ExecutorEventLog => ({
  v: 2,
  seq,
  at: 1762596180000 + seq,
  type: type as ExecutorEventLog['type'],
  data: {},
});

test('created->running->stopped and recovered ignored', () => {
  expect(reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/recovered', 3),
    ev('session/stopped', 4),
  ])).toBe('stopped');
});

test('rejects pause, created->stopped jumps and post-stopped start', () => {
  expect(() => reduceExecutorSessionStateLog([ev('session/paused')])).toThrow('invalid-transition');
  expect(() => reduceExecutorSessionStateLog([ev('session/created'), ev('session/stopped', 2)])).toThrow(
    'invalid-transition',
  );
  expect(() => reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/stopped', 3),
    ev('session/started', 4),
  ])).toThrow('invalid-transition');
});

test('maps the four state events and keeps two terminal states', () => {
  expect(stateAfterLog('created', 'session/created')).toBe('created');
  expect(stateAfterLog('created', 'session/started')).toBe('running');
  expect(stateAfterLog('created', 'session/stopped')).toBeUndefined();
  expect(stateAfterLog('created', 'session/failed')).toBeUndefined();
  expect(stateAfterLog('running', 'session/stopped')).toBe('stopped');
  expect(stateAfterLog('running', 'session/failed')).toBe('failed');
  expect(stateAfterLog('running', 'session/started')).toBeUndefined();
  expect(stateAfterLog('running', 'session/created')).toBeUndefined();
  expect(stateAfterLog('stopped', 'session/stopped')).toBeUndefined();
  expect(stateAfterLog('stopped', 'session/started')).toBeUndefined();
  expect(stateAfterLog('failed', 'session/stopped')).toBeUndefined();
  expect(stateAfterLog('created', 'session/recovered')).toBeUndefined();
  expect(EXECUTOR_SESSION_TRANSITIONS_Log.stopped).toEqual([]);
  expect(EXECUTOR_SESSION_TRANSITIONS_Log.failed).toEqual([]);
});

test('recovered is a session event but not a state event', () => {
  expect(isSessionStateEventLog('session/created')).toBe(true);
  expect(isSessionStateEventLog('session/started')).toBe(true);
  expect(isSessionStateEventLog('session/stopped')).toBe(true);
  expect(isSessionStateEventLog('session/failed')).toBe(true);
  expect(isSessionStateEventLog('session/recovered')).toBe(false);
  expect(isSessionStateEventLog('policy/set')).toBe(false);
});

test('other groups do not move state but unknown session events are corruption', () => {
  expect(reduceExecutorSessionStateLog([
    ev('session/created'),
    ev('policy/set', 2),
    ev('cycle/start', 3),
  ])).toBe('created');
  expect(() => reduceExecutorSessionStateLog([ev('session/resumed')])).toThrow('invalid-transition');
  expect(() => reduceExecutorSessionStateLog([ev('session/created'), ev('session/paused', 2)])).toThrow(
    'invalid-transition',
  );
});

const startedThenStopped = (): ExecutorEventLog[] => [
  ev('session/created', 1),
  ev('session/started', 2),
  ev('session/stopped', 3),
];

test('terminal states only accept title', () => {
  expect(reduceExecutorSessionStateLog([...startedThenStopped(), ev('title/title', 4)])).toBe('stopped');
  expect(reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/failed', 3),
    ev('title/title', 4),
  ])).toBe('failed');
  expect(() => reduceExecutorSessionStateLog([...startedThenStopped(), ev('log/repaired', 4)])).toThrow(
    'invalid-transition',
  );
  expect(() => reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/failed', 3),
    ev('cycle/start', 4),
  ])).toThrow('invalid-transition');
});

test('session/recovered only appends while running', () => {
  expect(reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/recovered', 3),
  ])).toBe('running');
  expect(() => reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/recovered', 2),
  ])).toThrow('invalid-transition');
  expect(() => reduceExecutorSessionStateLog([...startedThenStopped(), ev('session/recovered', 4)])).toThrow(
    'invalid-transition',
  );
  expect(() => reduceExecutorSessionStateLog([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/failed', 3),
    ev('session/recovered', 4),
  ])).toThrow('invalid-transition');
});
