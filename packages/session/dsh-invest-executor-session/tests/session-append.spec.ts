import { expect, test } from 'vitest';
import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown = {}): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data,
});
const call = (seq: number, target: ActionTarget): ExecutorEvent => ev(seq, 'action/call', {
  actionId: `a${seq}`, name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});
const order = (seq: number, executorId: string, accountId: string): ExecutorEvent => ev(seq, 'order/ack', {
  executorId, accountId, mode: 'paper', clientOrderId: `c${seq}`, status: 'ack',
});

test('rejects a non-contiguous batch before persistence and keeps lastSeq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack'), ev(2, 'order/ack')]);
  await expect(handle.append([ev(4, 'order/ack')])).rejects.toMatchObject({ code: 'sequence' });
  expect(handle.lastSeq).toBe(2);
  expect(await persistence.read('es_1')).toHaveLength(2);
  await handle.close();
});

test('serializes concurrent appends instead of double-claiming a seq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await Promise.all([handle.append([ev(1, 'order/ack')]), handle.append([ev(2, 'order/ack')])]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
  await handle.close();
});

test('rejects foreign executor and account targets', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await expect(handle.append([call(1, { kind: 'executor', executorId: 'missing', accountId: 'acc-1' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([call(1, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'other' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([order(1, 'paper:binance:spot', 'other')])).rejects.toMatchObject({
    code: 'foreign-target',
  });
  expect(await persistence.read('es_1')).toEqual([]);
  await handle.close();
});

test('accepts compose targets and matching executor/account targets', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([call(1, { kind: 'compose' })]);
  await handle.append([call(2, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'acc-1' })]);
  await handle.append([order(3, 'paper:binance:spot', 'acc-1')]);
  expect(handle.lastSeq).toBe(3);
  await handle.close();
});

test('rejects a malformed executor target as invalid-target', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  const target = { kind: 'executor', executorId: 'paper:binance:spot' } as unknown as ActionTarget;
  await expect(handle.append([call(1, target)])).rejects.toMatchObject({ code: 'invalid-target' });
  expect(await persistence.read('es_1')).toEqual([]);
  await handle.close();
});
