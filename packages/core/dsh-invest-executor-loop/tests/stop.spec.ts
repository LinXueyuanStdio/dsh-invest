import { expect, it } from 'vitest';
import type { ExecutorReceipt } from 'dsh-invest-executor';
import * as loopModule from '../src/index.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { flush, fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const EXEC = 'paper:binance:usdm';
const E1 = targetOf(EXEC, 'a1');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('records a coalesced event once and keeps the counts only on clock/tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await clock.emitCoalesced({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', pendingCount: 2 });
  expect(appended.find((event) => event.type === 'clock/coalesced')?.data)
    .toEqual({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', pendingCount: 2 });

  await clock.emit({ at: 1_200, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 2, barCount: 3 });
  const turns = appended.filter((event) => event.type === 'turn/start');
  expect(turns).toHaveLength(1);
  expect(turns[0]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 1 } });
  expect(appended.find((event) => event.type === 'clock/tick')?.data)
    .toEqual({ at: 1_200, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 2, barCount: 3 });
});

it('forwards restart options and records one restart tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 600_000 });
  loop.start(SCHEDULE, { lastTickAt: 0, tickSeq: 5 });

  expect(clock.starts).toEqual([{ schedule: SCHEDULE, options: { catchUp: undefined, lastTickAt: 0 } }]);
  await clock.emit({ at: 600_000, scheduledAt: 60_000, cause: 'restart' });
  expect(appended.find((event) => event.type === 'clock/tick')?.data)
    .toEqual({ at: 600_000, scheduledAt: 60_000, cause: 'restart', coalescedCount: 0, barCount: 0 });
  expect(appended.find((event) => event.type === 'turn/start')?.data)
    .toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 6 } });
  expect(appended.filter((event) => event.type === 'turn/start')).toHaveLength(1);
});

it('waits for the active turn and closes it as interrupted before clock/stopped', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC]!;
  const receipt = deferred<ExecutorReceipt>();
  e1.respond = async () => receipt.promise;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));

  const ticking = clock.emit({ cause: 'schedule' });
  await flush();
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);

  const stopping = loop.stop('session-stopped');
  expect(loop.status).toBe('running');
  await flush();
  expect(appended.some((event) => event.type === 'clock/stopped')).toBe(false);

  receipt.resolve({ requestId: 'r', status: 'accepted' });
  await ticking;
  await stopping;

  expect(loop.status).toBe('stopped');
  const types = appended.map((event) => event.type);
  expect(types.at(-1)).toBe('clock/stopped');
  expect(types.at(-2)).toBe('turn/end');
  expect(appended.at(-1)?.data).toEqual({ reason: 'session-stopped' });
  expect(appended.find((event) => event.type === 'turn/end')?.data).toEqual({ turn: 1, reason: 'interrupted' });
  expect(dataOf(appended, 'step/end')).toHaveLength(2);
});

it('opens no turn for a tick delivered after stop', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await loop.stop();
  const before = appended.length;

  await clock.emit({ cause: 'schedule' });
  expect(appended).toHaveLength(before);
  expect(lastTurn(appended)).toEqual({ reason: 'stopped' });
});

it('exports the loop surface', () => {
  expect(loopModule.createExecutorLoop).toBeTypeOf('function');
  expect(loopModule.LoopError).toBeTypeOf('function');
});
