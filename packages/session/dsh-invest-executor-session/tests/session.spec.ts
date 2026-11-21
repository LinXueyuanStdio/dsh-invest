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

test('rejects action/rejected for an executor that is not in the header', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_foreign'), persistence });
  await expect(handle.append([{
    seq: 1, time: 1762596180001, type: 'action/rejected',
    data: { actionId: 'a1', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'acc-1' }, reason: 'no' },
  }])).rejects.toMatchObject({ code: 'foreign-target' });
  await handle.close();
});

test('all callers of close await the same writer close', async () => {
  const base = createMemoryExecutorSessionPersistence();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const persistence = {
    ...base,
    async create(header: Parameters<typeof base.create>[0]) {
      const writer = await base.create(header);
      return { ...writer, close: async () => { await gate; await writer.close(); } };
    },
  };
  const handle = await createExecutorSession({ header: sampleHeader('es_close'), persistence });
  let secondDone = false;
  const first = handle.close();
  const second = handle.close().then(() => { secondDone = true; });
  await Promise.resolve();
  expect(secondDone).toBe(false);
  release();
  await Promise.all([first, second]);
  expect(secondDone).toBe(true);
});
