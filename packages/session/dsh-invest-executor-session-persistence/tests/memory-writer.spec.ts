import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';
import { sampleHeader } from '../src/testing.ts';

const ev = (seq: number): ExecutorEvent => ({ seq, time: 1762596180000 + seq, type: 'order/ack', data: {} });

test('append rejects gaps and duplicates, then accepts the contiguous batch', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1), ev(2)]);
  await expect(writer.append([ev(4)])).rejects.toMatchObject({ code: 'duplicate' });
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'duplicate' });
  expect(await persistence.read('es_1')).toHaveLength(2);
  await writer.append([ev(3)]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2, 3]);
  await writer.close();
});

test('append copies the batch and read returns detached events', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  const data = { qty: 1 };
  const batch = [{ ...ev(1), data }];
  await writer.append(batch);
  data.qty = 2;
  const [stored] = await persistence.read('es_1');
  expect(stored?.data).toEqual({ qty: 1 });
  (stored as { data: { qty: number } }).data.qty = 3;
  expect((await persistence.read('es_1'))[0]?.data).toEqual({ qty: 1 });
  await writer.close();
});

test('flush resolves, including for an empty batch', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([]);
  await writer.flush();
  await writer.flush();
  expect(await persistence.read('es_1')).toEqual([]);
  await writer.close();
});

test('close is idempotent and every later write rejects closed', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1)]);
  await writer.close();
  await writer.close();
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.append([])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
});

test('reopening continues from the stored tail', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1)]);
  await writer.close();
  const reopened = await persistence.open('es_1');
  await reopened.append([ev(2)]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
  await reopened.close();
});
