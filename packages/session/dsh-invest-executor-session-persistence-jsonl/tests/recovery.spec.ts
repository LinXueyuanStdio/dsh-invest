import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorSessionWarning } from '../src/types.ts';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';
import { sessionDirectory, sessionFile } from '../src/paths.ts';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';

const warnings: ExecutorSessionWarning[] = [];
const roots: string[] = [];
afterEach(async () => {
  warnings.length = 0;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'executor-recovery-'));
  roots.push(root);
  const persistence = createJsonlExecutorSessionPersistence({
    root, project: 'p', onWarning: (warning) => warnings.push(warning),
  });
  return { root, persistence };
}

const headerLine = (id: string, createdAt = 1) => JSON.stringify(sampleHeader(id, createdAt)) + '\n';
const eventLine = (seq: number, type: string, data: unknown = {}) =>
  JSON.stringify({ seq, time: seq, type, data }) + '\n';

async function writeLog(root: string, id: string, body: string): Promise<string> {
  const dir = sessionDirectory(root, 'p', id);
  await mkdir(dir, { recursive: true });
  const file = sessionFile(dir, 1);
  await writeFile(file, body);
  return file;
}

test('selects the numerically highest generation and keeps older files intact', async () => {
  const { root, persistence } = await setup();
  const dir = sessionDirectory(root, 'p', 'es_1');
  await mkdir(dir, { recursive: true });
  const v1 = sessionFile(dir, 1);
  const v2 = sessionFile(dir, 2);
  await writeFile(v1, headerLine('es_1') + eventLine(1, 'title/title'));
  await writeFile(v2, headerLine('es_1') + eventLine(1, 'order/ack') + eventLine(2, 'fill/fill'));
  const before = await readFile(v1, 'utf8');

  const events = await persistence.read('es_1');
  expect(events.map((event) => event.type)).toEqual(['order/ack', 'fill/fill']);
  expect(await readFile(v1, 'utf8')).toBe(before);
});

test('drops only an unterminated final line with a torn-tail warning', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_2',
    headerLine('es_2') + eventLine(1, 'order/ack') + '{"seq":2,"time":2,"type":"title/title","data":{',
  );
  expect((await persistence.read('es_2')).map((event) => event.seq)).toEqual([1]);
  expect(warnings.map((warning) => warning.code)).toContain('torn-tail');
});

test('drops a complete JSON line that has no trailing newline', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_3',
    headerLine('es_3') + eventLine(1, 'order/ack') + JSON.stringify({
      seq: 2, time: 2, type: 'title/title', data: {},
    }),
  );
  expect((await persistence.read('es_3')).map((event) => event.seq)).toEqual([1]);
  expect(warnings.map((warning) => warning.code)).toContain('torn-tail');
});

test('rejects a corrupt middle line instead of skipping history', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_4',
    headerLine('es_4') + eventLine(1, 'order/ack') + 'not-json\n' + eventLine(3, 'order/ack'),
  );
  await expect(persistence.read('es_4')).rejects.toMatchObject({ code: 'io' });
});

test('rejects an invalid complete final line and a seq gap', async () => {
  const { root, persistence } = await setup();
  await writeLog(root, 'es_5', headerLine('es_5') + eventLine(1, 'order/ack') + '{"seq":2,"time":2\n');
  await expect(persistence.read('es_5')).rejects.toMatchObject({ code: 'io' });

  await writeLog(root, 'es_6', headerLine('es_6') + eventLine(1, 'order/ack') + eventLine(3, 'order/ack'));
  await expect(persistence.read('es_6')).rejects.toMatchObject({ code: 'io' });
});

test('open truncates a torn tail before the next append', async () => {
  const { root, persistence } = await setup();
  const file = await writeLog(
    root,
    'es_7',
    headerLine('es_7') + eventLine(1, 'order/ack') + JSON.stringify({
      seq: 2, time: 2, type: 'title/title', data: {},
    }),
  );
  const writer = await persistence.open('es_7');
  await writer.append([{ seq: 2, time: 3, type: 'title/title', data: {} }]);
  await writer.close();

  expect((await readFile(file, 'utf8')).endsWith('\n')).toBe(true);
  expect((await persistence.read('es_7')).map((event) => event.seq)).toEqual([1, 2]);
});

test('list is read-only, sorted, and skips an unreadable session with a warning', async () => {
  const { root, persistence } = await setup();
  await writeLog(root, 'es_2', headerLine('es_2', 2) + eventLine(1, 'order/ack'));
  await writeLog(
    root,
    'es_1',
    headerLine('es_1', 1) + eventLine(1, 'order/ack') + eventLine(2, 'order/ack'),
  );
  await writeLog(root, 'es_bad', '{"type":"nope"}\n');

  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: 1, lastSeq: 2 },
    { executorSessionId: 'es_2', createdAt: 2, lastSeq: 1 },
  ]);
  expect(warnings.map((warning) => warning.code)).toContain('unreadable-session');
});
