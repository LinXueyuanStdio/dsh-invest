import { expect, test } from 'vitest';
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'] = 'session/created'): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

test('creates, appends, closes, and reopens at the persisted seq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const header = sampleHeader('es_1');
  const handle = await createExecutorSession({ header, persistence });
  expect(handle.id).toBe('es_1');
  expect(handle.lastSeq).toBe(0);
  await handle.append([ev(1)]);
  expect(handle.lastSeq).toBe(1);
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(reopened.lastSeq).toBe(1);
  expect(reopened.header).toEqual(header);
  await expect(reopened.append([ev(3)])).rejects.toMatchObject({ code: 'sequence' });
  await reopened.close();
});

test('create propagates a duplicate from persistence', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await expect(
    createExecutorSession({ header: sampleHeader('es_1'), persistence }),
  ).rejects.toMatchObject({ code: 'duplicate' });
});

test('create rejects a secret-bearing header as invalid-header', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const bad = { ...sampleHeader('es_1'), apiSecret: 'x' } as unknown as ExecutorSessionHeader;
  await expect(createExecutorSession({ header: bad, persistence })).rejects.toMatchObject({
    code: 'invalid-header',
  });
  expect(await persistence.list()).toEqual([]);
});

test('open rejects a missing session as not-found', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(
    openExecutorSession({ executorSessionId: 'missing', persistence }),
  ).rejects.toMatchObject({ code: 'not-found' });
});
