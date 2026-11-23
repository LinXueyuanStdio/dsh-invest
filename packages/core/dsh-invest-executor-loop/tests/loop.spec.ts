import { expect, it } from 'vitest';
import { LoopError, createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;

it('opens one turn per clock tick and records an empty tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock({ nextAt: 1_000 });
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE);
  await clock.emit({ at: 1_000, scheduledAt: 1_000, cause: 'schedule' });

  expect(appended.map((event) => event.type)).toEqual([
    'clock/started', 'clock/tick', 'turn/start', 'step/start', 'step/end', 'turn/end',
  ]);
  expect(appended[0]?.data).toEqual({ schedule: SCHEDULE, nextAt: 1_000 });
  expect(appended[1]?.data).toEqual({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 0, barCount: 0 });
  expect(appended[2]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 1 } });
  expect(appended[3]?.data).toEqual({ turn: 1, step: 1 });
  expect(appended[4]?.data).toEqual({ turn: 1, step: 1, status: 'ok' });
  expect(appended[5]?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('numbers every turn and tick and starts idempotently', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE);
  loop.start(SCHEDULE);
  expect(clock.starts).toHaveLength(1);

  await clock.emit({ cause: 'schedule' });
  await clock.emit({ cause: 'schedule' });
  const starts = appended.filter((event) => event.type === 'turn/start').map((event) => event.data);
  expect(starts).toEqual([
    { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } },
    { turn: 2, trigger: { kind: 'clock', tickSeq: 2 } },
  ]);
});

it('continues tickSeq from the start option', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE, { tickSeq: 7 });
  await clock.emit({ cause: 'manual' });
  expect(appended.find((event) => event.type === 'turn/start')?.data)
    .toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 8 } });
});

it('stops once, waits for the clock, and refuses to restart', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  expect(loop.status).toBe('idle');
  loop.start(SCHEDULE);
  expect(loop.status).toBe('running');

  const first = loop.stop('user');
  const second = loop.stop('user');
  expect(second).toBe(first);
  await first;

  expect(loop.status).toBe('stopped');
  expect(clock.stopCalls).toBe(1);
  expect(appended.at(-1)?.type).toBe('clock/stopped');
  expect(appended.at(-1)?.data).toEqual({ reason: 'user' });
  expect(() => loop.start(SCHEDULE)).toThrow(LoopError);
  expect(() => loop.start(SCHEDULE)).toThrow('stopped');
});

it('wakes the clock with a manual request while running and refuses otherwise', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  expect(loop.wake()).toBe(false);
  loop.start(SCHEDULE);
  expect(loop.wake()).toBe(true);
  expect(clock.requests).toEqual(['manual']);

  await clock.emit({ cause: 'manual' });
  expect(appended.find((event) => event.type === 'clock/tick')?.data)
    .toMatchObject({ cause: 'manual', barCount: 0 });

  await loop.stop();
  expect(loop.wake()).toBe(false);
});

it('stops an idle loop without writing a clock event', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  await loop.stop();
  expect(loop.status).toBe('stopped');
  expect(appended).toEqual([]);
  expect(clock.stopCalls).toBe(1);
});
