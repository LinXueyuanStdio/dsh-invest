import { existsSync } from 'node:fs';
import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import {
  parseExecutorSessionHeaderLog,
  type ExecutorEvent,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import type { ExecutorSessionWarning } from '../src/types.ts';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';
import { sessionDirectory, sessionFile } from '../src/paths.ts';
import { createJsonlExecutorSessionPersistenceLog } from '../src/log.ts';

const Log = 2;

const ev = (seq: number): ExecutorEventLog => ({
  v: 2,
  seq,
  at: 1762596180000 + seq,
  type: 'session/started',
  data: {},
});

const legacyEvent = (seq: number): ExecutorEvent => ({
  seq,
  time: 1762596180000 + seq,
  type: 'order/ack',
  data: {},
});

function header(sessionId = 'exs_1', createdAt = 1762596180000): ExecutorSessionHeaderLog {
  return parseExecutorSessionHeaderLog({
    v: 2,
    kind: 'header',
    sessionId,
    seq: 0,
    createdAt,
    by: 'human:lxy',
    timezone: 'Asia/Shanghai',
    restore: 'auto',
    agents: ['a1'],
    accounts: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'spot',
      mode: 'paper',
      venue: 'binance',
      accountId: 'acc-1',
      accountRef: 'vault:binance-paper-01',
      instruments: ['BTC/USDT'],
    }],
    policies: {},
    generation: 1,
  });
}

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup(onWarning?: (warning: ExecutorSessionWarning) => void) {
  const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-v2-'));
  roots.push(root);
  const persistence = createJsonlExecutorSessionPersistenceLog({
    root,
    project: 'p',
    ...(onWarning === undefined ? {} : { onWarning }),
  });
  const fileOf = (sessionId: string): string => sessionFile(sessionDirectory(root, 'p', sessionId), Log);
  return { root, persistence, fileOf };
}

function lines(text: string): string[] {
  return text.trimEnd().split('\n');
}

test('create writes nothing; the first append materializes header-first v2', async () => {
  const { persistence, fileOf } = await setup();
  const writer = await persistence.create(header('exs_1'));
  const file = fileOf('exs_1');
  expect(existsSync(file)).toBe(false);

  await writer.append([ev(1), ev(2)]);
  expect(existsSync(file)).toBe(true);
  const raw = await readFile(file, 'utf8');
  expect(raw.endsWith('\n')).toBe(true);
  const written = lines(raw);
  expect(written).toHaveLength(3);
  expect(JSON.parse(written[0]!)).toMatchObject({ v: 2, kind: 'header', sessionId: 'exs_1', seq: 0 });
  expect(written.slice(1).map((line) => JSON.parse(line))).toMatchObject([
    { v: 2, seq: 1, type: 'session/started' },
    { v: 2, seq: 2, type: 'session/started' },
  ]);

  expect((await persistence.read('exs_1')).map((event) => event.seq)).toEqual([1, 2]);
  expect(await persistence.readHeader!('exs_1')).toEqual(header('exs_1'));
  await writer.close();
});

test('flush materializes a header-only session, and open appends to the same file', async () => {
  const { persistence, fileOf } = await setup();
  const writer = await persistence.create(header('exs_2', 7));
  await writer.flush();
  expect(lines(await readFile(fileOf('exs_2'), 'utf8'))).toHaveLength(1);
  expect(await persistence.read('exs_2')).toEqual([]);
  expect(await persistence.list()).toEqual([{ sessionId: 'exs_2', createdAt: 7, lastSeq: 0 }]);
  await writer.close();

  const reopened = await persistence.open('exs_2');
  await reopened.append([ev(1)]);
  expect((await persistence.read('exs_2')).map((event) => event.seq)).toEqual([1]);
  expect(await persistence.list()).toEqual([{ sessionId: 'exs_2', createdAt: 7, lastSeq: 1 }]);
  await reopened.close();
});

test('append rejects a gap before writing it and a later contiguous batch succeeds', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(header('exs_3'));
  await writer.append([ev(1)]);
  await expect(writer.append([ev(3)])).rejects.toMatchObject({ code: 'duplicate' });
  expect((await persistence.read('exs_3')).map((event) => event.seq)).toEqual([1]);
  await writer.append([ev(2)]);
  expect((await persistence.read('exs_3')).map((event) => event.seq)).toEqual([1, 2]);
  await writer.close();
});

test('append refuses a v1-shaped event and leaves the log untouched', async () => {
  const { persistence, fileOf } = await setup();
  const writer = await persistence.create(header('exs_4'));
  await expect(writer.append([legacyEvent(1) as unknown as ExecutorEventLog]))
    .rejects.toThrow('invalid-envelope');
  expect(existsSync(fileOf('exs_4'))).toBe(false);
  await writer.append([ev(1)]);
  expect((await persistence.read('exs_4')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('close is idempotent, rejects later writes, and releases the lock', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(header('exs_5'));
  await writer.append([ev(1)]);
  await writer.close();
  await writer.close();
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });

  const reopened = await persistence.open('exs_5');
  await reopened.close();
});

test('create rejects a duplicate and open rejects a missing session', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(header('exs_6'));
  await writer.append([ev(1)]);
  await expect(persistence.create(header('exs_6'))).rejects.toMatchObject({ code: 'duplicate' });
  await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
  await expect(persistence.read('missing')).rejects.toMatchObject({ code: 'not-found' });
  expect(await persistence.readHeader!('missing')).toBeUndefined();
  await writer.close();
});

test('a v1 header passed to v2 create is refused as legacy-format', async () => {
  const { persistence } = await setup();
  await expect(persistence.create(sampleHeader('es_v1') as unknown as ExecutorSessionHeaderLog))
    .rejects.toMatchObject({ code: 'legacy-format' });
});

test('a v1 log is refused as legacy-format by open, read and readHeader', async () => {
  const { root, persistence } = await setup();
  const v1 = createJsonlExecutorSessionPersistence({ root, project: 'p' });
  const legacy = await v1.create(sampleHeader('es_v1'));
  await legacy.append([legacyEvent(1)]);
  await legacy.close();

  // 拒绝发生在抢锁之前：v1 仍是唯一的写者，接管失败的 open 不能把会话留成 locked。
  await expect(persistence.open('es_v1')).rejects.toThrow('legacy-format');
  await expect(persistence.read('es_v1')).rejects.toThrow('legacy-format');
  await expect(persistence.readHeader!('es_v1')).rejects.toThrow('legacy-format');
  expect(await persistence.list()).toEqual([]);

  const stillOpenable = await v1.open('es_v1');
  await stillOpenable.append([legacyEvent(2)]);
  await stillOpenable.close();
});

test('list skips a v1 session with an unreadable-session warning', async () => {
  const warnings: ExecutorSessionWarning[] = [];
  const { root, persistence } = await setup((warning) => { warnings.push(warning); });
  const v1 = createJsonlExecutorSessionPersistence({ root, project: 'p' });
  const legacy = await v1.create(sampleHeader('es_v1'));
  await legacy.append([legacyEvent(1)]);
  await legacy.close();

  const writer = await persistence.create(header('exs_7'));
  await writer.append([ev(1), ev(2)]);
  await writer.close();

  expect(await persistence.list()).toEqual([{ sessionId: 'exs_7', createdAt: 1762596180000, lastSeq: 2 }]);
  expect(warnings.map((warning) => warning.code)).toEqual(['unreadable-session']);
  expect(warnings[0]?.detail).toContain('legacy-format');
});

test('a torn tail is dropped on read and truncated on open', async () => {
  const warnings: ExecutorSessionWarning[] = [];
  const { persistence, fileOf } = await setup((warning) => { warnings.push(warning); });
  const writer = await persistence.create(header('exs_8'));
  await writer.append([ev(1), ev(2)]);
  await writer.close();

  const file = fileOf('exs_8');
  await appendFile(file, '{"v":2,"seq":3');
  expect((await persistence.read('exs_8')).map((event) => event.seq)).toEqual([1, 2]);
  expect(warnings).toContainEqual({ code: 'torn-tail', file });

  const reopened = await persistence.open('exs_8');
  await reopened.append([ev(3)]);
  await reopened.close();
  expect(lines(await readFile(file, 'utf8'))).toHaveLength(4);
  expect((await persistence.read('exs_8')).map((event) => event.seq)).toEqual([1, 2, 3]);
  expect(await persistence.list()).toEqual([{ sessionId: 'exs_8', createdAt: 1762596180000, lastSeq: 3 }]);
});

test('an id that cannot become a path segment rejects as io', async () => {
  const { persistence } = await setup();
  await expect(persistence.create(header('a/b'))).rejects.toMatchObject({ code: 'io' });
  expect(await persistence.list()).toEqual([]);
});

test('list scans the project directory and skips unmaterialized sessions', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(header('exs_9'));
  await writer.close();
  expect(await persistence.list()).toEqual([]);
});
