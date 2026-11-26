import { expect, test } from 'vitest';
import { parseExecutorEventLog } from '../../src/log/envelope.ts';

const envelope = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 2,
  seq: 1,
  at: 1,
  type: 'session/created',
  data: {},
  ...patch,
});

test('accepts a v2 envelope and keeps refs', () => {
  const event = parseExecutorEventLog(envelope({ refs: { trigger: 't', fire: 7 } }));
  expect(event.v).toBe(2);
  expect(event.refs).toEqual({ trigger: 't', fire: 7 });
  expect(event.ignorable).toBeUndefined();
});

test('rejects v1 and any other version', () => {
  expect(() => parseExecutorEventLog({
    v: 1, seq: 1, at: 1, type: 'session/created', data: {},
  })).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ v: '2' }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ v: undefined }))).toThrow('invalid-envelope');
});

test('requires ignorable on plugin records', () => {
  expect(() => parseExecutorEventLog(envelope({ type: 'plugin:x' }))).toThrow('plugin record');
  expect(() => parseExecutorEventLog(envelope({ type: 'plugin:', ignorable: true }))).toThrow(
    'plugin record',
  );
  const event = parseExecutorEventLog(envelope({ type: 'plugin:x', ignorable: true }));
  expect(event.type).toBe('plugin:x');
  expect(event.ignorable).toBe(true);
});

test('first-class events must not be ignorable', () => {
  expect(() => parseExecutorEventLog(envelope({ ignorable: true }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ ignorable: false }))).toThrow('invalid-envelope');
});

test('rejects unknown event types', () => {
  expect(() => parseExecutorEventLog(envelope({ type: 'session/paused' }))).toThrow('unknown');
  expect(() => parseExecutorEventLog(envelope({ type: 'order/submitted' }))).toThrow('unknown');
});

test('reports the v2 error codes on .code', () => {
  const codeOf = (value: unknown): unknown => {
    try {
      parseExecutorEventLog(value);
      return undefined;
    } catch (error) {
      return (error as { code?: unknown }).code;
    }
  };
  expect(codeOf(envelope({ v: 1 }))).toBe('invalid-envelope');
  expect(codeOf(envelope({ type: 'session/paused' }))).toBe('unknown-event');
});

test('rejects a malformed envelope', () => {
  expect(() => parseExecutorEventLog(null)).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog([])).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog('event')).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ seq: 0 }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ seq: 1.5 }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ seq: '1' }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ at: -1 }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ at: Number.NaN }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ type: '' }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ extra: 1 }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog({
    v: 2, seq: 1, at: 1, type: 'session/created',
  })).toThrow('invalid-envelope');
});

test('refs must be a plain object of strings and numbers', () => {
  expect(() => parseExecutorEventLog(envelope({ refs: [] }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ refs: null }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ refs: 'x' }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ refs: { at: true } }))).toThrow('invalid-envelope');
  expect(() => parseExecutorEventLog(envelope({ refs: { at: Number.NaN } }))).toThrow(
    'invalid-envelope',
  );
  const empty = parseExecutorEventLog(envelope({ refs: Object.create(null) as Record<string, never> }));
  expect(empty.refs).toEqual({});
});

test('rejects data that cannot survive a JSON round-trip', () => {
  expect(() => parseExecutorEventLog(envelope({ data: { qty: Number.NaN } }))).toThrow(
    'invalid-envelope',
  );
  expect(() => parseExecutorEventLog(envelope({ data: { qty: undefined } }))).toThrow(
    'invalid-envelope',
  );
});

test('keeps a literal __proto__ ref without polluting the prototype', () => {
  const refs = JSON.parse('{"__proto__":"p","trigger":"t"}') as Record<string, unknown>;
  const event = parseExecutorEventLog(envelope({ refs }));
  expect(Object.getPrototypeOf(event.refs)).toBe(Object.prototype);
  expect(Object.prototype.hasOwnProperty.call(event.refs, '__proto__')).toBe(true);
  expect(event.refs?.['__proto__']).toBe('p');
});

test('freezes the result and detaches it from the input', () => {
  const data = { qty: 1 };
  const refs = { order: 'co_1' };
  const event = parseExecutorEventLog(envelope({ data, refs }));
  expect(Object.isFrozen(event)).toBe(true);
  expect(Object.isFrozen(event.data)).toBe(true);
  expect(Object.isFrozen(event.refs)).toBe(true);
  data.qty = 2;
  refs.order = 'co_2';
  expect(event.data).toEqual({ qty: 1 });
  expect(event.refs).toEqual({ order: 'co_1' });
});
