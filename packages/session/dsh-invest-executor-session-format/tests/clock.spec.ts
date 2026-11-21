import { expect, test } from 'vitest';
import {
  assertClockCoalesced,
  assertClockStarted,
  assertClockStopped,
  assertClockTick,
} from '../src/payloads-clock.ts';

const every = { kind: 'every', everyMs: 60_000 } as const;

test('clock/started carries a parsed schedule and a next occurrence', () => {
  expect(() => assertClockStarted({ schedule: every, nextAt: 60_000 })).not.toThrow();
  expect(() => assertClockStarted({ schedule: every })).toThrow('clock');
  expect(() => assertClockStarted({
    schedule: { kind: 'cron', expression: '* * * * *' },
    nextAt: 1,
  })).toThrow('clock');
  expect(() => assertClockStarted({ schedule: every, nextAt: -1 })).toThrow('clock');
});

test('clock/tick is the authority for cause and counts', () => {
  const tick = {
    at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0,
  };
  expect(() => assertClockTick(tick)).not.toThrow();
  expect(() => assertClockTick({ ...tick, cause: 'heartbeat' })).toThrow('clock');
  expect(() => assertClockTick({ ...tick, barCount: -1 })).toThrow('clock');
  expect(() => assertClockTick({ ...tick, coalescedCount: 1.5 })).toThrow('clock');
  expect(() => assertClockTick({ ...tick, cause: 'bar', barCount: 2 })).not.toThrow();
  expect(() => assertClockTick({ ...tick, cause: 'restart', barCount: 0 })).not.toThrow();
});

test('clock/coalesced only reports schedule/bar coalescing', () => {
  const coalesced = { at: 60_000, scheduledAt: 60_000, cause: 'schedule', pendingCount: 1 };
  expect(() => assertClockCoalesced(coalesced)).not.toThrow();
  expect(() => assertClockCoalesced({ ...coalesced, cause: 'manual' })).toThrow('clock');
  expect(() => assertClockCoalesced({ ...coalesced, cause: 'restart' })).toThrow('clock');
  expect(() => assertClockCoalesced({ ...coalesced, pendingCount: 0 })).toThrow('clock');
  expect(() => assertClockCoalesced({ ...coalesced, cause: 'bar', pendingCount: 2 })).not.toThrow();
});

test('clock/stopped states a reason and nothing else', () => {
  expect(() => assertClockStopped({ reason: 'session-stopped' })).not.toThrow();
  expect(() => assertClockStopped({ reason: '' })).toThrow('clock');
  expect(() => assertClockStopped({})).toThrow('clock');
  expect(() => assertClockStopped({ reason: 'x', nextAt: 1 })).toThrow('clock');
});
