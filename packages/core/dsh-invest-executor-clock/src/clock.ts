import type { ClockSchedule, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-session-format';
import { ClockError } from './errors.ts';
import { MAX_TIMER_DELAY_MS, resolveSchedule, type ResolvedSchedule } from './schedule.ts';

export interface ClockTimers {
  setTimer(run: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface ClockOptions {
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly maxTimerDelayMs?: number;
}

export interface ClockStartOptions {
  readonly catchUp?: boolean;
  readonly lastTickAt?: number;
}

export interface ClockHandlers {
  onTick(tick: ExecutorClockTick): void | Promise<void>;
  onCoalesced?(event: ExecutorClockCoalesced): void | Promise<void>;
}

export interface Clock {
  readonly status: 'idle' | 'running' | 'stopped';
  readonly nextAt: number | undefined;
  readonly schedule: ClockSchedule | undefined;
  start(schedule: ClockSchedule, handlers: ClockHandlers, options?: ClockStartOptions): void;
  stop(): Promise<void>;
  requestTick(cause?: 'bar' | 'manual'): void;
}

const defaultTimers: ClockTimers = {
  setTimer: (run, delay) => {
    const handle = setTimeout(run, delay);
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clearTimer: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>); },
};

/** 每 session 一个 clock；一个 timer，一个 active tick。 */
export function createClock(options: ClockOptions = {}): Clock {
  const now = options.now ?? (() => Date.now());
  const timers = options.timers ?? defaultTimers;
  const maxDelay = options.maxTimerDelayMs ?? MAX_TIMER_DELAY_MS;

  let status: Clock['status'] = 'idle';
  let nextAt: number | undefined;
  let schedule: ClockSchedule | undefined;
  let handlers: ClockHandlers | undefined;
  let resolved: ResolvedSchedule | undefined;
  let timer: unknown;
  let stopping = false;
  let stopPromise: Promise<void> | undefined;
  let busy = false;
  let lastAt = -1;

  function clearTimer(): void {
    if (timer !== undefined) {
      timers.clearTimer(timer);
      timer = undefined;
    }
  }

  function arm(): void {
    clearTimer();
    if (nextAt === undefined) return;
    const delay = Math.max(0, Math.min(nextAt - now(), maxDelay));
    timer = timers.setTimer(onTimer, delay);
  }

  async function runTick(tick: ExecutorClockTick): Promise<void> {
    busy = true;
    try {
      await handlers?.onTick(tick);
      lastAt = tick.at;
    } catch {
      // clock 不拥有 loop 的错误策略；onTick 的拒绝已被吞掉，timer 继续。
    } finally {
      busy = false;
    }
  }

  function deliver(cause: 'schedule' | 'bar' | 'restart', scheduledAt: number): void {
    const at = Math.max(now(), lastAt + 1);
    const tick: ExecutorClockTick = {
      at,
      scheduledAt,
      cause,
      coalescedCount: 0,
      barCount: cause === 'bar' ? 1 : 0,
    };
    void runTick(tick);
  }

  function onTimer(): void {
    timer = undefined;
    if (status !== 'running' || stopping || nextAt === undefined) return;
    const due = nextAt;
    const current = now();
    if (current < due) {
      arm();
      return;
    }
    nextAt = resolved!.nextAfter(Math.max(current, due));
    arm();
    deliver('schedule', due);
  }

  return {
    get status() { return status; },
    get nextAt() { return nextAt; },
    get schedule() { return schedule; },
    start(nextSchedule, nextHandlers, startOptions = {}) {
      if (status === 'running') return;
      if (status === 'stopped') throw new ClockError('stopped', 'clock is stopped');
      const anchor = startOptions.lastTickAt ?? now();
      let candidate: ResolvedSchedule;
      try {
        candidate = resolveSchedule(nextSchedule, { anchor });
      } catch (error) {
        if (error instanceof ClockError) throw error;
        throw new ClockError('invalid-schedule', error instanceof Error ? error.message : String(error), { cause: error });
      }
      const first = candidate.nextAfter(now());
      if (first === undefined) throw new ClockError('invalid-schedule', 'schedule has no future occurrence');
      schedule = candidate.schedule;
      handlers = nextHandlers;
      resolved = candidate;
      nextAt = first;
      status = 'running';
      arm();
    },
    stop() {
      if (stopPromise !== undefined) return stopPromise;
      stopping = true;
      clearTimer();
      nextAt = undefined;
      const promise = (async () => {
        if (busy) await new Promise<void>((resolve) => setTimeout(resolve, 0));
        status = 'stopped';
      })();
      stopPromise = promise;
      return promise;
    },
    requestTick(_cause = 'manual') {
      if (status !== 'running' || stopping) throw new ClockError('not-running', 'clock is not running');
    },
  };
}
