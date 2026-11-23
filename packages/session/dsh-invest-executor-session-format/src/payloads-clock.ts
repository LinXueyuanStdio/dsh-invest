import { SessionFormatError } from './errors.ts';
import { parseClockSchedule, type ClockSchedule } from './clock.ts';

export type ClockTickCause = 'schedule' | 'bar' | 'restart' | 'manual';

export interface ExecutorClockStarted {
  readonly schedule: ClockSchedule;
  readonly nextAt: number;
}

export interface ExecutorClockTick {
  readonly at: number;
  readonly scheduledAt: number;
  readonly cause: ClockTickCause;
  readonly coalescedCount: number;
  readonly barCount: number;
}

export interface ExecutorClockCoalesced {
  readonly at: number;
  readonly scheduledAt: number;
  /** manual 也会折叠：人在 turn 里点下单不该被丢，只该合并成一次 pending。 */
  readonly cause: 'schedule' | 'bar' | 'manual';
  readonly pendingCount: number;
}

export interface ExecutorClockStopped {
  readonly reason: string;
}

const CONTROL = /[\u0000-\u001f\u007f]/;

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-event', `clock ${detail}`);
}

function plain(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} must be a plain object`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid(`${label} must be a plain object`);
  return value as Record<string, unknown>;
}

function exact(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    invalid(`${label} has unknown or missing keys`);
  }
}

function time(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(`${label} must be a non-negative safe integer`);
  }
  return value;
}

function count(value: unknown, label: string, min = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    invalid(`${label} must be a safe integer >= ${String(min)}`);
  }
  return value;
}

function text(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(`${label} must be a non-empty string of at most ${String(max)} characters`);
  }
  return value;
}

/** clock/started 的 schedule 重新走 format parser，nextAt 必须是已算好的非负时刻。 */
export function assertClockStarted(value: unknown): asserts value is ExecutorClockStarted {
  const data = plain(value, 'started');
  exact(data, ['schedule', 'nextAt'], 'started');
  parseClockSchedule(data['schedule']);
  time(data['nextAt'], 'started.nextAt');
}

/** clock/tick 是 cause/counts 的权威；不把 cause 和 barCount 耦合成二选一。 */
export function assertClockTick(value: unknown): asserts value is ExecutorClockTick {
  const data = plain(value, 'tick');
  exact(data, ['at', 'scheduledAt', 'cause', 'coalescedCount', 'barCount'], 'tick');
  time(data['at'], 'tick.at');
  time(data['scheduledAt'], 'tick.scheduledAt');
  const cause = data['cause'];
  if (cause !== 'schedule' && cause !== 'bar' && cause !== 'restart' && cause !== 'manual') {
    invalid('tick.cause is invalid');
  }
  count(data['coalescedCount'], 'tick.coalescedCount');
  count(data['barCount'], 'tick.barCount');
}

/** schedule/bar/manual 都会 coalesce；restart 由 clock 自己补一个 tick，不进入 pending。 */
export function assertClockCoalesced(value: unknown): asserts value is ExecutorClockCoalesced {
  const data = plain(value, 'coalesced');
  exact(data, ['at', 'scheduledAt', 'cause', 'pendingCount'], 'coalesced');
  time(data['at'], 'coalesced.at');
  time(data['scheduledAt'], 'coalesced.scheduledAt');
  const cause = data['cause'];
  if (cause !== 'schedule' && cause !== 'bar' && cause !== 'manual') invalid('coalesced.cause must be schedule, bar or manual');
  count(data['pendingCount'], 'coalesced.pendingCount', 1);
}

/** clock/stopped 只带 reason。 */
export function assertClockStopped(value: unknown): asserts value is ExecutorClockStopped {
  const data = plain(value, 'stopped');
  exact(data, ['reason'], 'stopped');
  text(data['reason'], 'stopped.reason');
}
