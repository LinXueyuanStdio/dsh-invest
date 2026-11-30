export interface ScheduleTimers {
  setTimer(run: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface TimeSourceOptions {
  readonly now?: () => number;
  readonly timers?: ScheduleTimers;
  readonly onTime: () => Promise<void>;
  readonly reportFailure: (error: unknown) => void;
  readonly minScanGapMs?: number;
  readonly maxDelayMs?: number;
}

export interface TimeSource {
  request(): void;
  arm(at: number | undefined): void;
  dispose(): Promise<void>;
}

export const MAX_TIMER_DELAY_MS = 2_147_483_647;

const defaultTimers: ScheduleTimers = {
  setTimer(run, delayMs) {
    const handle = setTimeout(run, delayMs);
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clearTimer(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function hostTimersOf(ctx: { timeout?: (run: () => void, delayMs: number) => () => void }): ScheduleTimers {
  if (typeof ctx.timeout === 'function') {
    const timeout = ctx.timeout.bind(ctx);
    return {
      setTimer: (run, delayMs) => timeout(run, delayMs),
      clearTimer: (handle) => { if (typeof handle === 'function') (handle as () => void)(); },
    };
  }
  return defaultTimers;
}

export function createTimeSource(options: TimeSourceOptions): TimeSource {
  const now = options.now ?? (() => Date.now());
  const timers = options.timers ?? defaultTimers;
  const minScanGapMs = Math.max(0, options.minScanGapMs ?? 1_000);
  const maxDelayMs = Math.max(1, options.maxDelayMs ?? MAX_TIMER_DELAY_MS);

  let closed = false;
  let timer: unknown;
  let running: Promise<void> | undefined;
  let again = false;
  let lastScanAt: number | undefined;

  const clear = (): void => {
    if (timer === undefined) return;
    timers.clearTimer(timer);
    timer = undefined;
  };

  const start = (): void => {
    if (closed || running !== undefined) return;
    lastScanAt = now();
    const work = options.onTime()
      .catch((error: unknown) => options.reportFailure(error))
      .finally(() => {
        running = undefined;
        if (closed) return;
        if (again) {
          again = false;
          request();
        }
      });
    running = work;
  };

  const request = (): void => {
    if (closed) return;
    if (running !== undefined) {
      again = true;
      return;
    }
    if (lastScanAt !== undefined && minScanGapMs > 0) {
      const wait = lastScanAt + minScanGapMs - now();
      if (wait > 0) {
        arm(now() + wait);
        return;
      }
    }
    start();
  };

  const arm = (at: number | undefined): void => {
    if (closed) return;
    clear();
    if (at === undefined) return;
    const delay = Math.max(0, Math.min(at - now(), maxDelayMs));
    timer = timers.setTimer(() => {
      timer = undefined;
      request();
    }, delay);
  };

  return {
    request,
    arm,
    async dispose() {
      if (closed) return;
      closed = true;
      clear();
      await running;
    },
  };
}
