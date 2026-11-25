import { expect, test } from 'vitest';
import {
  EXECUTOR_V2_EVENT_GROUPS,
  EXECUTOR_V2_EVENT_TYPES,
  groupOfV2,
  isV2EventType,
} from '../../src/v2/events.ts';

test('has 22 groups and 69 exact types', () => {
  expect(EXECUTOR_V2_EVENT_GROUPS).toHaveLength(22);
  expect(EXECUTOR_V2_EVENT_TYPES).toHaveLength(69);
  expect(EXECUTOR_V2_EVENT_TYPES).toContain('session/started');
  expect(EXECUTOR_V2_EVENT_TYPES).not.toContain('session/paused');
  expect(EXECUTOR_V2_EVENT_TYPES).not.toContain('reconcile/assigned');
});

test('type prefixes cover exactly the declared groups', () => {
  expect(new Set(EXECUTOR_V2_EVENT_TYPES.map(groupOfV2))).toEqual(new Set(EXECUTOR_V2_EVENT_GROUPS));
  expect(new Set(EXECUTOR_V2_EVENT_TYPES).size).toBe(69);
});

test('guards only accept v2 types', () => {
  expect(isV2EventType('order/intent')).toBe(true);
  expect(isV2EventType('session/paused')).toBe(false);
  expect(isV2EventType('plugin:x')).toBe(false);
  expect(groupOfV2('market/watch-truncated')).toBe('market');
});
