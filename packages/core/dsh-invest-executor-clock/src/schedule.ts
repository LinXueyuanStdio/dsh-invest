import { parseClockSchedule, type ClockSchedule } from 'dsh-invest-executor-session-format';
import { ClockError } from './errors.ts';

export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export interface ResolvedSchedule {
  readonly schedule: ClockSchedule;
  nextAfter(after: number): number | undefined;
}

function parse(schedule: ClockSchedule): ClockSchedule {
  try {
    return parseClockSchedule(schedule);
  } catch (error) {
    throw new ClockError('invalid-schedule', error instanceof Error ? error.message : 'unreadable schedule', { cause: error });
  }
}

/** 把 schedule 变成 nextAfter(after)；every 以 anchor 为相位。 */
export function resolveSchedule(schedule: ClockSchedule, options: { readonly anchor: number }): ResolvedSchedule {
  const parsed = parse(schedule);
  const { anchor } = options;
  if (!Number.isSafeInteger(anchor) || anchor < 0) {
    throw new ClockError('invalid-schedule', `anchor ${String(anchor)} is not a non-negative safe integer`);
  }
  if (parsed.kind === 'every') {
    const step = parsed.everyMs;
    return {
      schedule: parsed,
      nextAfter: (after) => anchor + (Math.floor((after - anchor) / step) + 1) * step,
    };
  }
  throw new ClockError('invalid-schedule', `unsupported schedule kind ${parsed.kind}`);
}
