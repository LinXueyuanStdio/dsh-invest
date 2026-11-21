import { expect, test } from 'vitest';
import { EXECUTOR_EVENT_TYPES, groupOf } from '../src/events.ts';
import { assertEventSequence, parseExecutorEvent } from '../src/envelope.ts';

test('has exactly the 16 first-class groups in spec order', () => {
  const groups = new Set(EXECUTOR_EVENT_TYPES.map((type) => groupOf(type)));
  expect([...groups]).toEqual([
    'session', 'link', 'turn', 'step', 'clock', 'market', 'action', 'risk', 'venue',
    'order', 'fill', 'position', 'account', 'reconcile', 'error', 'title',
  ]);
});

test('lists exactly 53 first-class event types', () => {
  expect(EXECUTOR_EVENT_TYPES).toHaveLength(53);
  expect(new Set(EXECUTOR_EVENT_TYPES).size).toBe(53);
  expect(EXECUTOR_EVENT_TYPES).toContain('order/reconciled');
  expect(EXECUTOR_EVENT_TYPES).toContain('reconcile/assigned');
  expect(EXECUTOR_EVENT_TYPES).toEqual(expect.arrayContaining([
    'clock/started', 'clock/tick', 'clock/coalesced', 'clock/stopped',
  ]));
  expect(groupOf('clock/tick')).toBe('clock');
});

test('rejects an unknown first-class type', () => {
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'approval/request', data: {} })).toThrow(
    'unknown-event',
  );
});

test('accepts an unknown ignorable plugin record', () => {
  const event = parseExecutorEvent({ seq: 1, time: 1, type: 'plugin:foo', data: {}, ignorable: true });
  expect(event.type).toBe('plugin:foo');
  expect(event.ignorable).toBe(true);
});

test('plugin records and first-class events have opposite ignorable rules', () => {
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'plugin:foo', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({
    seq: 1, time: 1, type: 'order/ack', data: {}, ignorable: true,
  })).toThrow('invalid-event');
});

test('rejects a malformed envelope', () => {
  expect(() => parseExecutorEvent({ seq: 0, time: 1, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1.5, time: 1, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1.5, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'order/ack', data: {}, extra: 1 })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent(null)).toThrow('invalid-event');
});

test('rejects non-lossless data and detaches the returned event', () => {
  expect(() => parseExecutorEvent({
    seq: 1, time: 1, type: 'order/ack', data: { qty: Number.NaN },
  })).toThrow('invalid-event');

  const input = { seq: 1, time: 1, type: 'order/ack', data: { qty: 1 } };
  const event = parseExecutorEvent(input);
  input.data.qty = 2;
  expect(event.data).toEqual({ qty: 1 });
  expect(Object.isFrozen(event)).toBe(true);
});

test('assertEventSequence rejects gaps, duplicates and a non-1 start', () => {
  const ev = (seq: number) => ({ seq, time: 1, type: 'order/ack' as const, data: {} });
  expect(() => assertEventSequence([ev(1), ev(2)])).not.toThrow();
  expect(() => assertEventSequence([ev(2)])).toThrow('sequence');
  expect(() => assertEventSequence([ev(1), ev(3)])).toThrow('sequence');
  expect(() => assertEventSequence([ev(1), ev(1)])).toThrow('sequence');
});
