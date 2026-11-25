import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { ComposeExecutor } from 'dsh-invest-executor';
import type { ClockSchedule } from 'dsh-invest-executor-clock';
import type { ExecutorLoop, InboundBar, LoopStartOptions, LoopStatus } from 'dsh-invest-executor-loop';
import { createSessionCompose } from '../../../src/host/trading/executor-session-compose.ts';
import { createExecutorSessionRuntime, shouldWakeOnSubmit } from '../../../src/host/trading/executor-session-runtime.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { EVERY_MINUTE, event, fakeTimers, flush, handleOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

const BAR: InboundBar = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 };

function fakeLoop() {
  const state: { status: LoopStatus } = { status: 'idle' };
  const starts: Array<{ schedule: ClockSchedule; options: LoopStartOptions | undefined }> = [];
  const bars: InboundBar[] = [];
  const stops: string[] = [];
  let wakes = 0;
  const loop: ExecutorLoop = {
    get status() { return state.status; },
    start(schedule, options) { starts.push({ schedule, options }); state.status = 'running'; },
    onBar(bar) { bars.push(bar); return true; },
    wake() { wakes += 1; return state.status === 'running'; },
    inbox: () => [],
    async stop(reason) { stops.push(reason ?? 'stopped'); state.status = 'stopped'; },
  };
  return { loop, starts, bars, stops, wakes: () => wakes };
}

async function rig(options: { events?: Parameters<typeof handleOf>[0]; useRealLoop?: boolean; onAttach?: (handle: unknown) => void; onDetach?: (id: string) => void } = {}) {
  const { handle, appended } = handleOf(options.events ?? []);
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  const openExecution = () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT });
  const compose = await createSessionCompose({ registry, handle, bind: host.bind, openExecution, now: () => 1_000 });
  const time = fakeTimers();
  const fake = fakeLoop();
  const runtime = createExecutorSessionRuntime({
    composeOf: () => compose as unknown as ComposeExecutor,
    market: { observe: async () => [] },
    now: time.now, timers: time.timers,
    ...(options.onAttach === undefined ? {} : { onAttach: options.onAttach }),
    ...(options.onDetach === undefined ? {} : { onDetach: options.onDetach }),
    ...(options.useRealLoop === true ? {} : { createLoop: () => fake.loop }),
  });
  return { runtime, handle, appended, compose, time, fake };
}

it('opens with the header schedule, catch-up, lastTickAt, and the projected tickSeq', async () => {
  const { runtime, handle, fake } = await rig({ events: [
    event(1, 'session/running', {}),
    event(2, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(3, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(4, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 3 } }),
  ] });
  await runtime.opened(handle);
  expect(fake.starts).toEqual([{ schedule: EVERY_MINUTE, options: { catchUp: true, lastTickAt: 60_000, tickSeq: 3 } }]);
});

it('creates without catch-up and attaches one session per id', async () => {
  const { runtime, handle, fake } = await rig();
  await runtime.created(handle);
  await runtime.created(handle);
  expect(fake.starts).toHaveLength(1);
  expect(fake.starts[0]?.options).toEqual({ catchUp: false, lastTickAt: undefined, tickSeq: 0 });
  expect(runtime.size).toBe(1);
});

it('hands a bar to the loop and leaves the clock to the loop on release', async () => {
  const { runtime, handle, fake } = await rig({ events: [event(1, 'session/running', {})] });
  await runtime.opened(handle);
  const clock = runtime.clockOf('es_1')!;
  expect(runtime.onBar('es_1', BAR)).toBe(true);
  expect(runtime.onBar('missing', BAR)).toBe(false);
  expect(fake.bars).toEqual([BAR]);

  await runtime.release('es_1');
  await runtime.release('es_1');
  expect(fake.stops).toEqual(['session-closed']);
  expect(runtime.size).toBe(0);
  expect(runtime.clockOf('es_1')).toBeUndefined();
  expect(clock.status).toBe('idle');
});

it('notifies attach once and detach on release', async () => {
  const attached: string[] = [];
  const detached: string[] = [];
  const { runtime, handle } = await rig({
    onAttach: (entry) => { attached.push((entry as { id: string }).id); },
    onDetach: (id) => { detached.push(id); },
  });
  await runtime.created(handle);
  await runtime.created(handle);
  expect(attached).toEqual(['es_1']);
  await runtime.release('es_1');
  await runtime.release('es_1');
  expect(detached).toEqual(['es_1']);
});

it('does not attach a stopped session and does not detach what never attached', async () => {
  const attached: string[] = [];
  const detached: string[] = [];
  const { runtime, handle } = await rig({
    events: [event(1, 'session/created', {}), event(2, 'session/stopped', {})],
    onAttach: (entry) => { attached.push((entry as { id: string }).id); },
    onDetach: (id) => { detached.push(id); },
  });
  await runtime.opened(handle);
  expect(attached).toEqual([]);
  await runtime.release('es_1');
  expect(detached).toEqual([]);
});

it('does not attach a legacy paused session', async () => {
  const attached: string[] = [];
  const { runtime, handle, fake } = await rig({
    events: [event(1, 'session/created', {}), event(2, 'session/running', {}), event(3, 'session/paused', {})],
    onAttach: (entry) => { attached.push((entry as { id: string }).id); },
  });
  await runtime.opened(handle);
  expect(fake.starts).toEqual([]);
  expect(attached).toEqual([]);
  expect(runtime.size).toBe(0);
});

it('lets the real loop write clock/started and one tick per catch-up', async () => {
  const { runtime, handle, appended, time } = await rig({ useRealLoop: true, events: [
    event(1, 'session/running', {}),
    event(2, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(3, 'clock/tick', { at: 59_000, scheduledAt: 59_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(4, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
  ] });
  await runtime.opened(handle);
  await flush();
  expect(appended.map((entry) => entry.type)).toEqual(['clock/started']);
  const clock = runtime.clockOf('es_1')!;
  expect(clock.status).toBe('running');
  expect(clock.nextAt).toBe(119_000);
  expect((clock as unknown as { append?: unknown }).append).toBeUndefined();

  await time.fire();
  expect(appended.map((entry) => entry.type).slice(0, 3)).toEqual(['clock/started', 'clock/tick', 'turn/start']);
  expect(appended[1]?.data).toMatchObject({ cause: 'restart', scheduledAt: 119_000 });
  expect(appended[2]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 2 } });
  expect(appended.filter((entry) => entry.type === 'clock/tick')).toHaveLength(1);
});

it('buffers a bar in the loop before the tick it requests is delivered', async () => {
  const { runtime, handle, appended, time } = await rig({ useRealLoop: true, events: [event(1, 'session/running', {})] });
  await runtime.opened(handle);
  await flush();
  const loop = runtime.loopOf('es_1')!;
  expect(runtime.clockOf('es_1')?.nextAt).toBe(1_060_000);

  expect(runtime.onBar('es_1', BAR)).toBe(true);
  expect(loop.inbox()).toHaveLength(1);
  await flush();

  expect(appended.find((entry) => entry.type === 'clock/tick')?.data).toMatchObject({ cause: 'bar', barCount: 1 });
  expect(appended.filter((entry) => entry.type === 'market/observation').map((entry) => entry.data)).toEqual([{
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 1_000_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2,
  }]);
  expect(appended.some((entry) => entry.type === 'market/bar')).toBe(false);

  await runtime.release('es_1');
  expect(appended.at(-1)?.type).toBe('clock/stopped');
  expect(appended.at(-1)?.data).toEqual({ reason: 'session-closed' });
  expect(runtime.clockOf('es_1')).toBeUndefined();
});

it('forwards a wake to the loop and ignores unknown ids', async () => {
  const { runtime, handle, fake } = await rig({ events: [event(1, 'session/running', {})] });
  expect(runtime.wake('es_1')).toBe(false);
  await runtime.opened(handle);
  expect(runtime.wake('es_1')).toBe(true);
  expect(runtime.wake('missing')).toBe(false);
  expect(fake.wakes()).toBe(1);
  await runtime.release('es_1');
  expect(runtime.wake('es_1')).toBe(false);
});

it('wakes only for admissions that are not inject', async () => {
  expect(shouldWakeOnSubmit('immediate')).toBe(true);
  expect(shouldWakeOnSubmit('next-step')).toBe(true);
  expect(shouldWakeOnSubmit('next-turn')).toBe(true);
  expect(shouldWakeOnSubmit('inject')).toBe(false);
});

it('wakes the real clock into a manual tick without waiting for the schedule', async () => {
  const { runtime, handle, appended } = await rig({ useRealLoop: true, events: [event(1, 'session/running', {})] });
  await runtime.opened(handle);
  await flush();
  expect(appended.some((entry) => entry.type === 'clock/tick')).toBe(false);
  expect(runtime.wake('es_1')).toBe(true);
  await flush();
  expect(appended.find((entry) => entry.type === 'clock/tick')?.data).toMatchObject({ cause: 'manual', barCount: 0 });
  await runtime.release('es_1');
});

it('does not start the loop for an already stopped migrated session', async () => {
  const { runtime, handle, fake } = await rig({ events: [
    event(1, 'session/created', { status: 'created' }),
    event(2, 'session/stopped', { status: 'stopped' }),
  ] });
  await runtime.opened(handle);
  expect(fake.starts).toEqual([]);
  expect(runtime.size).toBe(0);
  await runtime.release('es_1');
  expect(fake.stops).toEqual([]);
});
