import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import {
  createMemoryExecutorSessionPersistence,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type']): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

function recording(persistence: ExecutorSessionPersistence) {
  const calls: string[] = [];
  const wrap = (writer: ExecutorSessionWriter): ExecutorSessionWriter => ({
    executorSessionId: writer.executorSessionId,
    header: writer.header,
    append: (events) => writer.append(events),
    flush: async () => { calls.push('flush'); await writer.flush(); },
    close: async () => { calls.push('close'); await writer.close(); },
  });
  return {
    calls,
    persistence: {
      create: async (header) => wrap(await persistence.create(header)),
      open: async (id) => wrap(await persistence.open(id)),
      list: () => persistence.list(),
      read: (id) => persistence.read(id),
    } satisfies ExecutorSessionPersistence,
  };
}

test('events replays in order from an inclusive seq and stops at the tail', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack'), ev(2, 'order/ack'), ev(3, 'order/ack')]);

  const seqs: number[] = [];
  for await (const event of handle.events({ fromSeq: 2 })) seqs.push(event.seq);
  expect(seqs).toEqual([2, 3]);
  await handle.close();
});

test('a later events call sees a new tail from the beginning', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack')]);
  await handle.append([ev(2, 'order/ack')]);
  const seqs: number[] = [];
  for await (const event of handle.events()) seqs.push(event.seq);
  expect(seqs).toEqual([1, 2]);
  await handle.close();
});

test('close releases the writer, does not flush, and is idempotent', async () => {
  const recorder = recording(createMemoryExecutorSessionPersistence());
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence: recorder.persistence });
  await handle.append([ev(1, 'order/ack')]);
  await handle.close();
  await handle.close();
  expect(recorder.calls).toEqual(['close']);
  await expect(handle.append([ev(2, 'order/ack')])).rejects.toMatchObject({ code: 'closed' });
  await expect(handle.flush()).rejects.toMatchObject({ code: 'closed' });
});

test('flush delegates to the writer even before an append', async () => {
  const recorder = recording(createMemoryExecutorSessionPersistence());
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence: recorder.persistence });
  await handle.flush();
  expect(recorder.calls).toEqual(['flush']);
  const seqs: number[] = [];
  for await (const event of handle.events()) seqs.push(event.seq);
  expect(seqs).toEqual([]);
  await handle.close();
});
