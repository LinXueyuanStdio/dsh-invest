import { expect, test } from 'vitest';
import type { ExecutorEventV2 } from 'dsh-invest-executor-session-format';
import {
  EXECUTOR_SESSION_TRANSITIONS_V2,
  isSessionStateEventV2,
  reduceExecutorSessionStateV2,
  stateAfterV2,
} from '../src/state-v2.ts';

const ev = (type: string, seq = 1): ExecutorEventV2 => ({
  v: 2,
  seq,
  at: 1762596180000 + seq,
  type: type as ExecutorEventV2['type'],
  data: {},
});

test('created->running->stopped and recovered ignored', () => {
  expect(reduceExecutorSessionStateV2([
    ev('session/created', 1),
    ev('session/started', 2),
    ev('session/recovered', 3),
    ev('session/stopped', 4),
  ])).toBe('stopped');
});

test('rejects pause and post-stopped start', () => {
  expect(() => reduceExecutorSessionStateV2([ev('session/paused')])).toThrow('invalid-transition');
  expect(() => reduceExecutorSessionStateV2([ev('session/stopped'), ev('session/started', 2)])).toThrow(
    'invalid-transition',
  );
});

test('maps the four state events and keeps two terminal states', () => {
  expect(stateAfterV2('created', 'session/created')).toBe('created');
  expect(stateAfterV2('created', 'session/started')).toBe('running');
  expect(stateAfterV2('created', 'session/stopped')).toBe('stopped');
  expect(stateAfterV2('created', 'session/failed')).toBe('failed');
  expect(stateAfterV2('running', 'session/stopped')).toBe('stopped');
  expect(stateAfterV2('running', 'session/failed')).toBe('failed');
  expect(stateAfterV2('running', 'session/started')).toBeUndefined();
  expect(stateAfterV2('running', 'session/created')).toBeUndefined();
  expect(stateAfterV2('stopped', 'session/stopped')).toBeUndefined();
  expect(stateAfterV2('stopped', 'session/started')).toBeUndefined();
  expect(stateAfterV2('failed', 'session/stopped')).toBeUndefined();
  expect(stateAfterV2('created', 'session/recovered')).toBeUndefined();
  expect(EXECUTOR_SESSION_TRANSITIONS_V2.stopped).toEqual([]);
  expect(EXECUTOR_SESSION_TRANSITIONS_V2.failed).toEqual([]);
});

test('recovered is a session event but not a state event', () => {
  expect(isSessionStateEventV2('session/created')).toBe(true);
  expect(isSessionStateEventV2('session/started')).toBe(true);
  expect(isSessionStateEventV2('session/stopped')).toBe(true);
  expect(isSessionStateEventV2('session/failed')).toBe(true);
  expect(isSessionStateEventV2('session/recovered')).toBe(false);
  expect(isSessionStateEventV2('policy/set')).toBe(false);
});

test('other groups do not move state but unknown session events are corruption', () => {
  expect(reduceExecutorSessionStateV2([
    ev('session/created'),
    ev('policy/set', 2),
    ev('cycle/start', 3),
  ])).toBe('created');
  expect(() => reduceExecutorSessionStateV2([ev('session/resumed')])).toThrow('invalid-transition');
  expect(() => reduceExecutorSessionStateV2([ev('session/created'), ev('session/paused', 2)])).toThrow(
    'invalid-transition',
  );
});

test('terminal states only accept title', () => {
  expect(reduceExecutorSessionStateV2([ev('session/stopped'), ev('title/title', 2)])).toBe('stopped');
  expect(reduceExecutorSessionStateV2([ev('session/failed'), ev('title/title', 2)])).toBe('failed');
  expect(() => reduceExecutorSessionStateV2([ev('session/stopped'), ev('log/repaired', 2)])).toThrow(
    'invalid-transition',
  );
  expect(() => reduceExecutorSessionStateV2([ev('session/failed'), ev('cycle/start', 2)])).toThrow(
    'invalid-transition',
  );
  expect(() => reduceExecutorSessionStateV2([ev('session/stopped'), ev('session/recovered', 2)])).toThrow(
    'invalid-transition',
  );
});
