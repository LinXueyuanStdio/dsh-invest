import { expect, test } from 'vitest';
import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown = {}): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data,
});
const call = (seq: number, target: ActionTarget): ExecutorEvent => ev(seq, 'action/call', {
  actionId: `a${seq}`, name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});

test('reopen continues from the persisted tail and replays identical payloads', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  const batch = [
    ev(1, 'session/created'),
    call(2, { kind: 'compose' }),
    ev(3, 'title/title', { text: '执行会话 · binance/perp · paper', source: 'auto' }),
  ];
  await handle.append(batch);
  await handle.flush();
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(reopened.lastSeq).toBe(3);
  const replayed: ExecutorEvent[] = [];
  for await (const event of reopened.events()) replayed.push(event);
  expect(replayed).toEqual(batch);

  await reopened.append([ev(4, 'session/running')]);
  expect(reopened.state).toBe('running');
  await reopened.close();

  const again = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(again.lastSeq).toBe(4);
  expect(again.state).toBe('running');
  await again.close();
});

test('close before any append leaves an empty log and no invented event', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence });
  await handle.close();
  expect(handle.lastSeq).toBe(0);
  expect(await persistence.read('es_2')).toEqual([]);

  const reopened = await openExecutorSession({ executorSessionId: 'es_2', persistence });
  expect(reopened.lastSeq).toBe(0);
  expect(reopened.state).toBe('created');
  const replayed: ExecutorEvent[] = [];
  for await (const event of reopened.events()) replayed.push(event);
  expect(replayed).toEqual([]);
  await reopened.close();
});

test('a reopen closes an interrupted turn and step without truncating history', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_4'), persistence });
  await handle.append([
    ev(1, 'session/created'),
    ev(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
    ev(3, 'step/start', { turn: 1, step: 1 }),
  ]);
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_4', persistence });
  expect(reopened.lastSeq).toBe(5);
  const replayed: ExecutorEvent[] = [];
  for await (const event of reopened.events()) replayed.push(event);
  expect(replayed.map((event) => event.type)).toEqual([
    'session/created', 'turn/start', 'step/start', 'step/end', 'turn/end',
  ]);
  expect(replayed[3]?.data).toEqual({ turn: 1, step: 1, status: 'error' });
  expect(replayed[4]?.data).toEqual({ turn: 1, reason: 'interrupted' });
  await reopened.close();
});

test('a second open while a writer is active rejects and succeeds after close', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_3'), persistence });
  await handle.append([ev(1, 'session/created')]);
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_3', persistence });
  await expect(
    openExecutorSession({ executorSessionId: 'es_3', persistence }),
  ).rejects.toMatchObject({ code: 'duplicate' });
  await reopened.close();
  await expect(
    openExecutorSession({ executorSessionId: 'es_3', persistence }),
  ).resolves.toBeDefined();
});
