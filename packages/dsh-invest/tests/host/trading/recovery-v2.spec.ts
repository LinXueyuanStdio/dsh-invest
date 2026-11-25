import { expect, it } from 'vitest';
import type { ComposeExecutor } from 'dsh-invest-executor';
import type { ClockSchedule } from 'dsh-invest-executor-clock';
import type { ExecutorLoop, LoopStartOptions, LoopStatus } from 'dsh-invest-executor-loop';
import { sessionSeedOf } from '../../../src/host/trading/executor-session-compose.ts';
import { createExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts';
import { EVERY_MINUTE, event, fakeTimers, handleOf } from './helpers/executor-session.ts';

const CREATED = [event(1, 'session/created', {})];
const RUNNING = [...CREATED, event(2, 'session/running', {})];
const PAUSED = [...RUNNING, event(3, 'session/paused', {})];
const STOPPED = [...RUNNING, event(3, 'session/stopped', {})];
const FAILED = [...RUNNING, event(3, 'session/failed', {})];
const INTERRUPTED = [...RUNNING, event(3, 'session/interrupted', {})];

function fakeLoop() {
  const state: { status: LoopStatus } = { status: 'idle' };
  const starts: Array<{ schedule: ClockSchedule; options: LoopStartOptions | undefined }> = [];
  const loop: ExecutorLoop = {
    get status() { return state.status; },
    start(schedule, options) { starts.push({ schedule, options }); state.status = 'running'; },
    onBar() { return true; },
    wake() { return true; },
    inbox: () => [],
    async stop() { state.status = 'stopped'; },
  };
  return { loop, starts };
}

async function recover(events: Parameters<typeof handleOf>[0], method: 'opened' | 'created' = 'opened') {
  const { handle } = handleOf(events);
  const attached: string[] = [];
  const composes: string[] = [];
  const time = fakeTimers();
  const fake = fakeLoop();
  const runtime = createExecutorSessionRuntime({
    composeOf: () => { composes.push('compose'); return {} as unknown as ComposeExecutor; },
    market: { observe: async () => [] },
    now: time.now,
    timers: time.timers,
    createLoop: () => fake.loop,
    onAttach: (entry) => { attached.push(entry.id); },
  });
  const seed = await sessionSeedOf(handle);
  await runtime[method](handle);
  return { seed, attached, composes, starts: fake.starts, runtime };
}

it('recovers a session whose last state is running', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(RUNNING);
  expect(seed).toMatchObject({ terminal: false, recoverable: true });
  expect(composes).toHaveLength(1);
  expect(attached).toEqual(['es_1']);
  expect(starts).toEqual([{ schedule: EVERY_MINUTE, options: { catchUp: true, lastTickAt: undefined, tickSeq: 0 } }]);
  expect(runtime.size).toBe(1);
  await runtime.release('es_1');
});

it('leaves a created session detached', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(CREATED);
  expect(seed).toMatchObject({ terminal: false, recoverable: false });
  expect(composes).toEqual([]);
  expect(attached).toEqual([]);
  expect(starts).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('leaves a legacy paused session detached', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(PAUSED);
  expect(seed).toMatchObject({ terminal: false, recoverable: false });
  expect(composes).toEqual([]);
  expect(attached).toEqual([]);
  expect(starts).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('leaves a stopped session detached', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(STOPPED);
  expect(seed).toMatchObject({ terminal: true, recoverable: false });
  expect(composes).toEqual([]);
  expect(attached).toEqual([]);
  expect(starts).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('leaves a failed session detached', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(FAILED);
  expect(seed).toMatchObject({ terminal: true, recoverable: false });
  expect(composes).toEqual([]);
  expect(attached).toEqual([]);
  expect(starts).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('leaves an interrupted session detached', async () => {
  const { seed, attached, composes, starts, runtime } = await recover(INTERRUPTED);
  expect(seed).toMatchObject({ terminal: true, recoverable: false });
  expect(composes).toEqual([]);
  expect(attached).toEqual([]);
  expect(starts).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('arms a fresh session on live create even though its log has no running state', async () => {
  const { seed, attached, starts, runtime } = await recover([], 'created');
  expect(seed.recoverable).toBe(false);
  expect(attached).toEqual(['es_1']);
  expect(starts).toEqual([{ schedule: EVERY_MINUTE, options: { catchUp: false, lastTickAt: undefined, tickSeq: 0 } }]);
  await runtime.release('es_1');
});
