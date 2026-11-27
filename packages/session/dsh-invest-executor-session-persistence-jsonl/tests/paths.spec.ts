import { expect, test } from 'vitest';
import { encodePathSegment, legacyProjectDirectory, sessionDirectory, sessionFile } from '../src/paths.ts';

test('encodes ids injectively into one safe segment', () => {
  expect(encodePathSegment('a/b')).toBe('a%2Fb');
  expect(encodePathSegment('a%2Fb')).toBe('a%252Fb');
  expect(encodePathSegment('a/b')).not.toBe(encodePathSegment('a%2Fb'));
  expect(encodePathSegment('  ')).toBe('%20%20');
});

test('builds the documented layout', () => {
  expect(sessionDirectory('/r', 'es_1')).toBe('/r/es_1');
  expect(sessionFile('/r/es_1')).toBe('/r/es_1/session.jsonl');
  expect(legacyProjectDirectory('/r')).toBe('/r/_no-cwd');
});

test('rejects empty and traversal-shaped ids', () => {
  expect(() => sessionDirectory('/r', '')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', '../x')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'a/b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'a\\b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'a\u0000b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'a..b')).toThrow('invalid-id');
});

test('rejects a relative root', () => {
  expect(() => sessionDirectory('relative', 'es_1')).toThrow('invalid-root');
});
