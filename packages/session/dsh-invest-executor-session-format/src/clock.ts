import { SessionFormatError } from './errors.ts';

/** 创建时若未指定 clock 使用的默认周期:5 分钟。 */
export const DEFAULT_CLOCK_EVERY_MS = 5 * 60_000;

/** executor session 的不可变调度配置；格式层只校验结构，不解析 recurrence。 */
export type ClockSchedule =
  | { readonly kind: 'every'; readonly everyMs: number }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone: string }
  | { readonly kind: 'rrule'; readonly rrule: string };

/** header.clock 的 wire 形状。 */
export interface ExecutorSessionClock {
  readonly schedule: ClockSchedule;
}

const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_EVERY_MS = 86_400_000;

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-header', detail);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], detail: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    invalid(`${detail} has an unexpected key`);
  }
}

function text(value: unknown, key: string, max: number): string {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(`clock.${key} must be a non-empty string of at most ${String(max)} characters`);
  }
  return value;
}

function rruleText(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > 2_000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    invalid('clock.rrule must be a non-empty two-line-capable string of at most 2000 characters');
  }
  return value;
}

function scheduleEvery(value: Record<string, unknown>): ClockSchedule {
  exactKeys(value, ['kind', 'everyMs'], 'clock.schedule');
  if (
    typeof value['everyMs'] !== 'number'
    || !Number.isSafeInteger(value['everyMs'])
    || value['everyMs'] < 1_000
    || value['everyMs'] > MAX_EVERY_MS
  ) {
    invalid('clock.everyMs must be a safe integer between 1000 and 86400000');
  }
  return Object.freeze({ kind: 'every', everyMs: value['everyMs'] });
}

function scheduleCron(value: Record<string, unknown>): ClockSchedule {
  exactKeys(value, ['kind', 'expression', 'timeZone'], 'clock.schedule');
  const expression = text(value['expression'], 'expression', 200);
  const timeZone = text(value['timeZone'], 'timeZone', 100);
  return Object.freeze({ kind: 'cron', expression, timeZone });
}

function scheduleRrule(value: Record<string, unknown>): ClockSchedule {
  exactKeys(value, ['kind', 'rrule'], 'clock.schedule');
  const rrule = rruleText(value['rrule']);
  return Object.freeze({ kind: 'rrule', rrule });
}

/** 严格解析 schedule；不补默认，也不执行 recurrence。 */
export function parseClockSchedule(value: unknown): ClockSchedule {
  if (!isPlain(value)) invalid('clock.schedule must be a plain object');
  switch (value['kind']) {
    case 'every': return scheduleEvery(value);
    case 'cron': return scheduleCron(value);
    case 'rrule': return scheduleRrule(value);
    default: return invalid('clock.kind must be "every", "cron", or "rrule"');
  }
}

/** 创建路径：`undefined` 才补默认；显式值仍走严格 parser。 */
export function resolveClockSchedule(value?: unknown): ClockSchedule {
  if (value === undefined) {
    return Object.freeze({ kind: 'every', everyMs: DEFAULT_CLOCK_EVERY_MS });
  }
  return parseClockSchedule(value);
}

/** 严格解析 header.clock，不补默认。 */
export function parseSessionClock(value: unknown): ExecutorSessionClock {
  if (!isPlain(value)) invalid('clock must be a plain object');
  exactKeys(value, ['schedule'], 'clock');
  if (!('schedule' in value)) invalid('clock.schedule missing');
  return Object.freeze({ schedule: parseClockSchedule(value['schedule']) });
}

/** 创建路径：`undefined` 才补默认 clock。 */
export function resolveSessionClock(value?: unknown): ExecutorSessionClock {
  if (value === undefined) {
    return Object.freeze({
      schedule: Object.freeze({ kind: 'every', everyMs: DEFAULT_CLOCK_EVERY_MS }),
    });
  }
  return parseSessionClock(value);
}
