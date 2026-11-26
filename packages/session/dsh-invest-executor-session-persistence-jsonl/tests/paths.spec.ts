import { expect, test } from 'vitest';
import { encodePathSegment, sessionDirectory, sessionFile } from '../src/paths.ts';

test('encodes ids injectively into one safe segment', () => {
  expect(encodePathSegment('a/b')).toBe('a%2Fb');
  expect(encodePathSegment('a%2Fb')).toBe('a%252Fb');
  expect(encodePathSegment('a/b')).not.toBe(encodePathSegment('a%2Fb'));
  expect(encodePathSegment('  ')).toBe('%20%20');
});

test('builds the documented layout', () => {
  expect(sessionDirectory('/r', 'dsh-invest', 'es_1')).toBe('/r/--dsh-invest--/es_1');
  expect(sessionFile('/r/--dsh-invest--/es_1')).toBe('/r/--dsh-invest--/es_1/session.jsonl');
  expect(sessionDirectory('/r', null, 'es_1')).toBe('/r/_no-cwd/es_1');
});

test('rejects empty and traversal-shaped ids', () => {
  expect(() => sessionDirectory('/r', 'p', '')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', '../x')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a/b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a\\b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a\u0000b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a..b')).toThrow('invalid-id');
});

test('rejects a relative root', () => {
  expect(() => sessionDirectory('relative', 'p', 'es_1')).toThrow('invalid-root');
});
