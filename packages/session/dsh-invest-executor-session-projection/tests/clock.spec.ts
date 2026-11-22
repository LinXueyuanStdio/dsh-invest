import { expect, it } from 'vitest';
import { clockProjection, projectClock } from '../src/clock.ts';
import { projectExecutorSession } from '../src/snapshot.ts';
import { clockStarted, clockTick, ev } from './helpers/events.ts';

it('starts idle and folds a started clock', () => {
  expect(clockProjection.initialState()).toEqual({
    status: 'idle', schedule: null, nextAt: null, lastTickAt: null, lastCause: null,
    coalescedCount: 0, barCount: 0, asOfSeq: 0,
  });
  const state = projectClock([clockStarted(1, 60_000)]);
  expect(state).toMatchObject({ status: 'running', nextAt: 60_000, lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0, asOfSeq: 1 });
  expect(state.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
});

it('takes lastTickAt, cause and counts from the tick only', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    clockTick(3, 120_000, { cause: 'bar', coalescedCount: 1, barCount: 2 }),
  ]);
  expect(state).toMatchObject({ status: 'running', nextAt: 180_000, lastTickAt: 120_000, lastCause: 'bar', coalescedCount: 1, barCount: 2, asOfSeq: 3 });
});

it('ignores a duplicate or late tick instead of double counting', () => {
  const first = projectClock([clockStarted(1, 60_000), clockTick(2, 60_000, { barCount: 1 })]);
  expect(first).toMatchObject({ lastTickAt: 60_000, barCount: 1, asOfSeq: 2 });
  const duplicate = projectClock([clockStarted(1, 60_000), clockTick(2, 60_000, { barCount: 1 }), clockTick(3, 60_000, { barCount: 9 })]);
  expect(duplicate).toEqual(first);
  const late = projectClock([clockStarted(1, 60_000), clockTick(2, 120_000, { barCount: 2 }), clockTick(3, 60_000, { barCount: 9 })]);
  expect(late).toMatchObject({ lastTickAt: 120_000, barCount: 2, asOfSeq: 2 });
});

it('lets a coalesced event update only the count', () => {
  const state = projectClock([
    clockStarted(1, 60_000), clockTick(2, 60_000, { cause: 'bar', barCount: 1 }),
    ev(3, 'clock/coalesced', { at: 90_000, scheduledAt: 90_000, cause: 'schedule', pendingCount: 3 }),
  ]);
  expect(state).toMatchObject({ status: 'running', nextAt: 120_000, lastTickAt: 60_000, lastCause: 'bar', coalescedCount: 3, barCount: 1, asOfSeq: 3 });
  const afterTick = projectClock([
    clockStarted(1, 60_000), clockTick(2, 60_000, { cause: 'bar', barCount: 1 }),
    ev(3, 'clock/coalesced', { at: 90_000, scheduledAt: 90_000, cause: 'schedule', pendingCount: 3 }),
    clockTick(4, 120_000, { cause: 'schedule', coalescedCount: 2, barCount: 0 }),
  ]);
  expect(afterTick).toMatchObject({ coalescedCount: 2, barCount: 0, lastTickAt: 120_000, asOfSeq: 4 });
});

it('treats stopped as terminal', () => {
  const stopped = projectClock([clockStarted(1, 60_000), clockTick(2, 60_000, { barCount: 1 }), ev(3, 'clock/stopped', { reason: 'session-stopped' })]);
  expect(stopped).toMatchObject({ status: 'stopped', nextAt: null, lastTickAt: 60_000, barCount: 1, asOfSeq: 3 });
  const later = projectClock([
    clockStarted(1, 60_000), clockTick(2, 60_000, { barCount: 1 }), ev(3, 'clock/stopped', { reason: 'session-stopped' }),
    clockTick(4, 120_000, { barCount: 9 }), clockStarted(5, 180_000),
    ev(6, 'clock/coalesced', { at: 1, scheduledAt: 1, cause: 'schedule', pendingCount: 1 }),
  ]);
  expect(later).toEqual(stopped);
});

it('ignores a turn that references a tick the clock never emitted', () => {
  const state = projectClock([clockStarted(1, 60_000), ev(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 99 } })]);
  expect(state).toMatchObject({ status: 'running', asOfSeq: 1, lastTickAt: null });
  const snapshot = projectExecutorSession([clockStarted(1, 60_000), ev(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 99 } })]);
  expect(snapshot.asOfSeq).toBe(2);
  expect(snapshot.clock).toMatchObject({ status: 'running', lastTickAt: null, barCount: 0, asOfSeq: 1 });
});

it('never turns market events into clock counts', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    ev(2, 'market/bar', { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 1, price: 2 }),
    ev(3, 'market/observation', { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', price: 2 }),
  ]);
  expect(state).toMatchObject({ lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0, asOfSeq: 1 });
});

it('advances nextAt for an every schedule from the tick delivery time', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 120_000, { cause: 'schedule', coalescedCount: 0, barCount: 0 }),
  ]);
  expect(state.nextAt).toBe(180_000);
});
