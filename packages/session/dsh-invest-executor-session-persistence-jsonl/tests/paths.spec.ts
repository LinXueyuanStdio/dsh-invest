import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import {
  encodePathSegment,
  listGenerations,
  sessionDirectory,
  sessionFile,
} from '../src/paths.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

test('encodes ids injectively into one safe segment', () => {
  expect(encodePathSegment('a/b')).toBe('a%2Fb');
  expect(encodePathSegment('a%2Fb')).toBe('a%252Fb');
  expect(encodePathSegment('a/b')).not.toBe(encodePathSegment('a%2Fb'));
  expect(encodePathSegment('  ')).toBe('%20%20');
});

test('builds the documented layout', () => {
  expect(sessionDirectory('/r', 'dsh-invest', 'es_1')).toBe('/r/--dsh-invest--/es_1');
  expect(sessionFile('/r/--dsh-invest--/es_1', 1)).toBe('/r/--dsh-invest--/es_1/session.v1.jsonl');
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

test('rejects a relative root and a non-positive generation', () => {
  expect(() => sessionDirectory('relative', 'p', 'es_1')).toThrow('invalid-root');
  expect(() => sessionFile('/r/s', 0)).toThrow('invalid-generation');
  expect(() => sessionFile('/r/s', 1.5)).toThrow('invalid-generation');
});

test('lists generations numerically and ignores other files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-paths-'));
  dirs.push(dir);
  await writeFile(join(dir, 'session.v2.jsonl'), '');
  await writeFile(join(dir, 'session.v10.jsonl'), '');
  await writeFile(join(dir, 'session.lock'), '');
  await writeFile(join(dir, 'notes.txt'), '');
  expect(await listGenerations(dir)).toEqual([2, 10]);
});

test('returns an empty generation list for a missing directory', async () => {
  expect(await listGenerations('/definitely/missing/executor-dir')).toEqual([]);
});
