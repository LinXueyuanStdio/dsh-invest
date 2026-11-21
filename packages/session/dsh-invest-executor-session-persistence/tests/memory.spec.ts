import { expect, test } from 'vitest';
import { sampleHeader } from '../src/testing.ts';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';

test('create stores the header and an empty log; list reports lastSeq 0', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const header = sampleHeader('es_1');
  const writer = await persistence.create(header);
  expect(writer.executorSessionId).toBe('es_1');
  expect(writer.header).toEqual(header);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: header.createdAt, lastSeq: 0 },
  ]);
  expect(await persistence.read('es_1')).toEqual([]);
});

test('create rejects a duplicate id and keeps the original', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const first = await persistence.create(sampleHeader('es_1'));
  await expect(persistence.create(sampleHeader('es_1'))).rejects.toMatchObject({ code: 'duplicate' });
  expect(await persistence.list()).toHaveLength(1);
  await first.close();
});

test('open rejects a missing session without creating one', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
  expect(await persistence.list()).toEqual([]);
});

test('open rejects while a writer is active and succeeds after close', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await expect(persistence.open('es_1')).rejects.toMatchObject({ code: 'duplicate' });
  await writer.close();
  const reopened = await persistence.open('es_1');
  expect(reopened.header.executorSessionId).toBe('es_1');
  await reopened.close();
});

test('read and list do not acquire the writer', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([{ seq: 1, time: 1762596180001, type: 'session/created', data: {} }]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: sampleHeader('es_1').createdAt, lastSeq: 1 },
  ]);
  await writer.close();
});

test('read rejects a missing session', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(persistence.read('missing')).rejects.toMatchObject({ code: 'not-found' });
});
