import { expect, it } from 'vitest';
import type { ExecutorReceipt } from 'dsh-invest-executor';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const EXEC1 = 'paper:binance:usdm';
const EXEC2 = 'paper:binance:spot';
const E1 = targetOf(EXEC1, 'a1');
const E2 = targetOf(EXEC2, 'a2');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('claims an executor next-turn item at turn start and pumps it before pending items', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await clock.emit({ cause: 'schedule' });

  await compose.submit(call('order.place', E1, { actionId: 'n', admission: 'next-turn' }));
  await compose.submit(call('order.place', E1, { actionId: 'i', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 's', admission: 'next-step' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['n', 'i', 's']);
  expect(dataOf(appended, 'step/start')).toEqual([
    { turn: 1, step: 1 },
    { turn: 2, step: 1 },
    { turn: 2, step: 2 },
    { turn: 2, step: 3 },
    { turn: 2, step: 4 },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 2, reason: 'completed' });
});

it('runs the compose own action first, then executors in header order', async () => {
  const ran: string[] = [];
  const { compose, appended, executors } = loopCompose({
    ownActions: [{
      descriptor: { name: 'compose.pause', owner: 'compose', inputSchema: {}, riskClass: 'write' },
      execute: () => { ran.push('pause'); return { status: 'accepted' as const }; },
    }],
    executors: [{ executorId: EXEC1, accountId: 'a1' }, { executorId: EXEC2, accountId: 'a2' }],
  });
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await compose.submit(call('order.place', E2, { actionId: 'b' }));
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'p' }));
  await clock.emit({ cause: 'schedule' });

  expect(ran).toEqual(['pause']);
  expect(executors[EXEC1]!.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(executors[EXEC2]!.calls.map((entry) => entry.actionId)).toEqual(['b']);
  expect(dataOf(appended, 'step/start').slice(1)).toEqual([
    { turn: 1, step: 2 },
    { turn: 1, step: 3 },
    { turn: 1, step: 4 },
  ]);
});

it('queues an executor submit without executing it until the clock turn', async () => {
  const { compose, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  expect(e1.calls).toEqual([]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.owner, entry.status])).toEqual([['a', 'executor', 'pending']]);

  await clock.emit({ cause: 'schedule' });
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(compose.inbox()).toEqual([]);
});

it('keeps pumping one item per step until the executor inbox is empty', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 'b', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 'c', admission: 'next-step' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a', 'b', 'c']);
  expect(dataOf(appended, 'step/start')).toHaveLength(4);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'ok' },
    { turn: 1, step: 3, status: 'ok' },
    { turn: 1, step: 4, status: 'ok' },
  ]);
});

it('defers a next-turn item submitted during a turn to the following turn', async () => {
  const { compose, executors } = loopCompose({
    executors: [{ executorId: EXEC1, accountId: 'a1' }, { executorId: EXEC2, accountId: 'a2' }],
  });
  const e1 = executors[EXEC1]!;
  const e2 = executors[EXEC2]!;
  const gate = deferred<ExecutorReceipt>();
  e1.respond = async () => gate.promise;

  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));

  const ticking = clock.emit({ cause: 'schedule' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await compose.submit(call('order.place', E2, { actionId: 'later', admission: 'next-turn' }));
  gate.resolve({ requestId: 'r', status: 'accepted' });
  await ticking;
  expect(e2.calls).toEqual([]);

  await clock.emit({ cause: 'schedule' });
  expect(e2.calls.map((entry) => entry.actionId)).toEqual(['later']);
});

it('treats a business rejection as a normal result, not an error', async () => {
  const { compose, appended, executors } = loopCompose();
  executors[EXEC1]!.respond = async () => ({ requestId: 'r', status: 'rejected', data: { reason: 'venue-limit' } });
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { reason: 'venue-limit' } },
  ]);
  expect(dataOf(appended, 'error/error')).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'ok' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'completed' });
});

it('triggers one reconcile when an executor receipt is unknown', async () => {
  const { compose, executors } = loopCompose();
  executors[EXEC1]!.respond = async () => ({ requestId: 'r', status: 'unknown' });
  let reconciled = 0;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000, onUnknown: () => { reconciled += 1; } });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'u' }));
  await clock.emit({ cause: 'schedule' });
  expect(reconciled).toBe(1);
});
