import { expect, test } from 'vitest';
import {
  EXECUTOR_Log_EVENT_GROUPS,
  EXECUTOR_Log_EVENT_TYPES,
  groupOfLog,
  isLogEventType,
} from '../../src/log/events.ts';

test('has 22 groups and 69 exact types', () => {
  expect(EXECUTOR_Log_EVENT_GROUPS).toHaveLength(22);
  expect(EXECUTOR_Log_EVENT_TYPES).toHaveLength(69);
  expect(EXECUTOR_Log_EVENT_TYPES).toContain('session/started');
  expect(EXECUTOR_Log_EVENT_TYPES).not.toContain('session/paused');
  expect(EXECUTOR_Log_EVENT_TYPES).not.toContain('reconcile/assigned');
});

test('type prefixes cover exactly the declared groups', () => {
  expect(new Set(EXECUTOR_Log_EVENT_TYPES.map(groupOfLog))).toEqual(new Set(EXECUTOR_Log_EVENT_GROUPS));
  expect(new Set(EXECUTOR_Log_EVENT_TYPES).size).toBe(69);
});

test('guards only accept v2 types', () => {
  expect(isLogEventType('order/intent')).toBe(true);
  expect(isLogEventType('session/paused')).toBe(false);
  expect(isLogEventType('plugin:x')).toBe(false);
  expect(groupOfLog('market/watch-truncated')).toBe('market');
});
