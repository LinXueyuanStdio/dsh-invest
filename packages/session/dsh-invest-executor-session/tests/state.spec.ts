import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';
import { reduceExecutorSessionState, stateAfter } from '../src/state.ts';

const ev = (seq: number, type: ExecutorEvent['type']): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

test('maps the six state events and rejects illegal transitions', () => {
  expect(stateAfter('created', 'session/running')).toBe('running');
  expect(stateAfter('running', 'session/paused')).toBe('paused');
  expect(stateAfter('running', 'session/interrupted')).toBe('interrupted');
  expect(stateAfter('interrupted', 'session/running')).toBe('running');
  expect(stateAfter('stopped', 'session/running')).toBeUndefined();
  expect(stateAfter('created', 'session/paused')).toBeUndefined();
  expect(stateAfter('created', 'session/policy')).toBeUndefined();
});

test('reduces a log and throws on an illegal stored transition', () => {
  expect(reduceExecutorSessionState([
    ev(1, 'session/created'), ev(2, 'session/running'), ev(3, 'session/paused'),
  ])).toBe('paused');
  expect(() => reduceExecutorSessionState([
    ev(1, 'session/stopped'), ev(2, 'session/running'),
  ])).toThrow('invalid-transition');
});

test('the handle rejects an illegal transition without persisting it', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'session/stopped')]);
  expect(handle.state).toBe('stopped');
  await expect(handle.append([ev(2, 'session/running')])).rejects.toMatchObject({
    code: 'invalid-transition',
  });
  expect((await persistence.read('es_1')).map((event) => event.type)).toEqual(['session/stopped']);
  await handle.close();
});

test('open restores the state from the persisted log', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence });
  await handle.append([ev(1, 'session/created'), ev(2, 'session/running')]);
  await handle.close();
  const reopened = await openExecutorSession({ executorSessionId: 'es_2', persistence });
  expect(reopened.state).toBe('running');
  await reopened.close();
});
