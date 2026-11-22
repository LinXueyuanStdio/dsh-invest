import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';
import { projectDirectory, sessionDirectory, sessionFile } from '../src/paths.ts';
import { listSessionSummaries } from '../src/reader.ts';

const ev = (seq: number): ExecutorEvent => ({ seq, time: 1762596180000 + seq, type: 'order/ack', data: {} });
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-'));
  roots.push(root);
  return { root, persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }) };
}

test('create writes nothing; the first append materializes header + batch', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_1'));
  const file = sessionFile(sessionDirectory(root, 'p', 'es_1'), 1);
  expect(existsSync(file)).toBe(false);

  await writer.append([ev(1)]);
  expect(existsSync(file)).toBe(true);
  const lines = (await readFile(file, 'utf8')).trimEnd().split('\n');
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]!)).toMatchObject({ type: 'executor-session', version: 1 });
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('flush materializes a header-only session', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_2', 7));
  await writer.flush();
  const file = sessionFile(sessionDirectory(root, 'p', 'es_2'), 1);
  expect((await readFile(file, 'utf8')).trimEnd().split('\n')).toHaveLength(1);
  expect(await persistence.read('es_2')).toEqual([]);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_2', createdAt: 7, lastSeq: 0 },
  ]);
  await writer.close();
});

test('list reuses a summary until the log file changes', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_cache'));
  await writer.append([ev(1)]);
  const directory = projectDirectory(root, 'p');
  const cache = new Map();
  let reads = 0;
  const scan = (): Promise<readonly { lastSeq: number }[]> => listSessionSummaries(directory, {
    cache,
    onRead: () => { reads += 1; },
  });

  expect((await scan())[0]?.lastSeq).toBe(1);
  expect(reads).toBe(1);
  // 文件没动：只 stat，不再解析整份日志。
  expect((await scan())[0]?.lastSeq).toBe(1);
  expect(reads).toBe(1);
  // 追加之后 size 变了：只重读这一条。
  await writer.append([ev(2)]);
  expect((await scan())[0]?.lastSeq).toBe(2);
  expect(reads).toBe(2);
  await writer.close();
});

test('a failed append rejects io and a later append succeeds', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_3'));
  const file = sessionFile(sessionDirectory(root, 'p', 'es_3'), 1);
  await mkdir(file, { recursive: true });

  await expect(writer.append([ev(1)])).rejects.toMatchObject({ code: 'io' });
  await rmdir(file);

  await writer.append([ev(1)]);
  expect((await persistence.read('es_3')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('close is idempotent, rejects later writes, and releases the lock', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_4'));
  await writer.append([ev(1)]);
  await writer.close();
  await writer.close();
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.append([])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });

  const reopened = await persistence.open('es_4');
  await reopened.append([ev(2)]);
  expect((await persistence.read('es_4')).map((event) => event.seq)).toEqual([1, 2]);
  await reopened.close();
});

test('close before any append leaves no file and no listable session', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_5'));
  await writer.close();
  expect(existsSync(sessionFile(sessionDirectory(root, 'p', 'es_5'), 1))).toBe(false);
  await expect(persistence.read('es_5')).rejects.toMatchObject({ code: 'not-found' });
  expect(await persistence.list()).toEqual([]);
});

test('create rejects an existing session and open rejects a missing one', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_6'));
  await writer.append([ev(1)]);
  await expect(persistence.create(sampleHeader('es_6'))).rejects.toMatchObject({ code: 'duplicate' });
  await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
  await expect(persistence.open('es_6')).rejects.toMatchObject({ code: 'duplicate' });
  await writer.close();
});

test('append rejects a gap before writing it', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_7'));
  await writer.append([ev(1)]);
  await expect(writer.append([ev(3)])).rejects.toMatchObject({ code: 'duplicate' });
  expect((await persistence.read('es_7')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('an id that cannot become a path segment rejects as io', async () => {
  const { persistence } = await setup();
  await expect(persistence.create(sampleHeader('a/b'))).rejects.toMatchObject({ code: 'io' });
  expect(await persistence.list()).toEqual([]);
});
