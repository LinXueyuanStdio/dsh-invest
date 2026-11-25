import { expect, test } from 'vitest';
import { detectLogFormat as detectFromPackage } from 'dsh-invest-executor-session-format';
import { detectLogFormat } from '../src/format.ts';

test('re-exports the format package detector instead of reimplementing it', () => {
  expect(detectLogFormat).toBe(detectFromPackage);
});

test('detects a v1 header line and a v2 header line', () => {
  expect(detectLogFormat({ type: 'executor-session', version: 1 })).toBe('v1');
  expect(detectLogFormat({ v: 2, kind: 'header', sessionId: 'es_1' })).toBe('v2');
});

test('mixed, event-only and unknown lines are legacy-format', () => {
  expect(detectLogFormat({ type: 'executor-session', version: 1, v: 2, kind: 'header' })).toBe('legacy-format');
  expect(detectLogFormat({ v: 2, seq: 1, at: 1, type: 'session/created', data: {} })).toBe('legacy-format');
  expect(detectLogFormat({ type: 'executor-session' })).toBe('legacy-format');
  expect(detectLogFormat({})).toBe('legacy-format');
  expect(detectLogFormat(null)).toBe('legacy-format');
  expect(detectLogFormat('{"v":2,"kind":"header"}')).toBe('legacy-format');
});
