# Executor Clock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `dsh-invest-executor-clock`: one callback-driven, single-timer clock per executor session that turns a `ClockSchedule` (every / five-field cron / RRULE) plus explicit bar and manual requests into ordered ticks, with busy-time coalescing and one-tick restart catch-up.

**Architecture:** A pure recurrence adapter (`schedule.ts`) resolves occurrences with `@deepseek-ai/dsh-util-time` (`Cron`, `RRule`); it never writes events and never imports the executor runtime. `clock.ts` owns the state machine (`idle → running → stopped`), exactly one timer, one active tick, at most one pending coalesced tick, and monotonic `at` values. Handlers are plain callbacks: the executor loop (plan 08b) writes `clock/*` events from them, so this package has no session, compose, provider, or event dependency.

**Tech Stack:** TypeScript 7.0.2, Vitest 3.2.4, `dsh-invest-executor-session-format` (types + `ClockSchedule` validation only), `@deepseek-ai/dsh-util-time` 0.2.2-rc.3 (`Cron`, `RRule`; Temporal stays its internal arithmetic), Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §08.1 / §08.2 (the `clock/*` group is added by plan 01), §06, §11.2.

**Spec delta:** the spec has been updated for the 2026-11-21 grilling: the loop is clock-driven, `clock/*` is the 16th event group (52 events), `header.clock.schedule` is required, and `turn/start.trigger = { kind: 'clock', tickSeq }`. This plan implements the runtime half of that decision.

## Global Constraints

- One `Clock` per executor session, created by the host and injected into that session's loop. This package creates no global and no module-level singleton.
- Surface is exactly `start(schedule, handlers, options?)`, `stop()`, `requestTick(cause?)`, `nextAt`, `status`, `schedule`. There is no `pause`, no `every()` loop helper, and no event writing.
- `ClockSchedule` and the `clock/*` payload types come from `dsh-invest-executor-session-format` (`ClockSchedule`, `ExecutorClockTick`, `ExecutorClockCoalesced`, `ClockTickCause`). The package re-exports those type names unchanged and never redefines them.
- Exactly one timer exists. Every re-arm clears the previous handle first; `stop()` clears it before awaiting anything. The default delay cap is `MAX_TIMER_DELAY_MS = 2_147_483_647` (Node's largest timer delay); a farther `nextAt` is re-armed in capped hops without emitting an early tick.
- Recurrence is never hand-written: `every` is `anchor + k * everyMs`; `cron` is `Cron.parse(expression, timeZone)`; `rrule` is `RRule.parse(...)`. A bare `FREQ=...` value (plan 01 stores one) is framed with `DTSTART:<anchor>Z` before parsing, because `RRule` requires a DTSTART line. A two-line `DTSTART`/`RRULE` value is passed through untouched.
- A schedule is validated at `start()`; an unparseable rule, a non-positive `everyMs`, or a schedule with no future occurrence throws `ClockError('invalid-schedule')` and leaves the clock `idle` with no armed timer.
- `at` is strictly increasing per clock: `at = max(now(), lastAt + 1)`. A second tick inside the same millisecond therefore cannot be mistaken for a duplicate by the projection's `at > lastTickAt` rule (plan 05).
- A tick is never delivered synchronously from `start()` or `requestTick()`; the first delivery is always asynchronous, so a writer can persist `clock/started` before `clock/tick`.
- While a tick handler is unsettled the clock is busy: schedule and bar requests fold into at most one pending tick, and the next tick carries `coalescedCount` plus `barCount`. At most one `onCoalesced` is reported per busy episode. A `manual` request while busy is dropped (plan 01 forbids coalescing a manual tick).
- Restart catch-up needs `options.lastTickAt` (the last committed `clock/tick.at`, which plan 05's clock fold exposes). With it, at most one missed occurrence is emitted as `cause: 'restart'`; the next occurrence is recomputed from `now`, so a backlog is never replayed. Without it, no catch-up tick is emitted.
- `stop()` is idempotent and returns one stable promise. It clears the timer first, drops the pending tick, and resolves only after the active handler settles. `status` stays `running` until that point, then becomes `stopped`. `stopped` is terminal.
- Handler failures are contained: a rejected `onTick`/`onCoalesced` settles the tick and never throws out of a timer or out of `stop()`.
- Error vocabulary is closed: `ClockError` codes are `invalid-schedule`, `not-running`, `stopped`; every message starts with its code.
- The package is `private: true`, all cross-package imports use `workspace:*` and package names, and `.ts` extensions plus `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change. This is a Node project: `include: ['tests/**/*.spec.ts']`, no jsdom.

## Review Focus

- Two ticks must never run concurrently, and a coalesced occurrence must not be lost: the pending tick fires only after the active handler settles.
- A clock that restarted after a long outage must emit exactly one tick (`cause: 'restart'`) and then the next future occurrence — never one tick per missed occurrence.
- A timer that fires 1 ms early must re-arm for the same occurrence instead of emitting it twice; a timer that fires late must skip the missed occurrences instead of replaying them.
- `stop()` during a slow handler must not resolve before the handler settles, and the pending tick must not start after stop.
- A schedule that can never fire again (exhausted `RRULE` `COUNT`) must be rejected at `start()` with `invalid-schedule`, because `clock/started.nextAt` is a required number, not `null`.
- A cron/rrule expression must be rejected by the same util-time parser the rest of the harness uses; a hand-rolled fallback would silently disagree about DST and Vixie day matching.

---

## File Structure

| Path | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/errors.ts` | One error class with the closed code set | — | `ClockError`, `ClockErrorCode` |
| `src/schedule.ts` | `ClockSchedule` → occurrence arithmetic (`every`/`cron`/`rrule`), validation, canonical `nextAfter` | `errors.ts`, session-format types, `@deepseek-ai/dsh-util-time` | `ResolvedSchedule`, `resolveSchedule`, `MAX_TIMER_DELAY_MS` |
| `src/clock.ts` | State machine, one timer, busy/pending coalescing, monotonic `at`, catch-up, stop ordering, default timer adapter | `errors.ts`, `schedule.ts`, session-format payload types | `ClockTimers`, `ClockOptions`, `ClockStartOptions`, `ClockHandlers`, `Clock`, `createClock` |
| `src/index.ts` | Package surface; re-exports the session-format clock types unchanged | all above | re-exports |
| `package.json` | Modify: add the two dependency edges (`dsh-invest-executor-session-format`, `@deepseek-ai/dsh-util-time`); plan 00 created the skeleton with none | — | — |
| `tsconfig.json` / `tsconfig.tests.json` / `vitest.config.ts` | Owned by plan 00's 14-package skeleton; this plan never edits them | — | — |
| `tests/helpers/fake-time.ts` | Deterministic `now` + `ClockTimers` harness; no Vitest fake timers | clock types | `FakeTime`, `fakeTime`, `flush` |
| `tests/every.spec.ts` | `every` occurrences, anchor phase, invalid schedule | helper | — |
| `tests/recurrence.spec.ts` | cron and RRULE through util-time | helper | — |
| `tests/lifecycle.spec.ts` | start/stop/idempotence/`nextAt`/timer cap/default timer | helper | — |
| `tests/coalesce.spec.ts` | `requestTick`, busy coalescing, one `onCoalesced` per episode, manual drop | helper | — |
| `tests/restart.spec.ts` | catch-up, stop waits, post-stop errors, public surface | helper | — |

**Cross-package imports:** only `dsh-invest-executor-session-format` (types and `parseClockSchedule`) and `@deepseek-ai/dsh-util-time`. This package imports no executor, provider, session, projection, or loop package; the loop imports it, never the other way round.

---

### Task 1: Dependency edges, error vocabulary, and the `every` schedule

**Files:**
- Modify: `packages/core/dsh-invest-executor-clock/package.json` (add `dependencies`; plan 00 created the manifest with none, and its layout test pins that skeleton state)
- Create: `packages/core/dsh-invest-executor-clock/src/errors.ts`
- Create: `packages/core/dsh-invest-executor-clock/src/schedule.ts`
- Create: `packages/core/dsh-invest-executor-clock/src/index.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/every.spec.ts`

**Interfaces:**
- Consumes: `ClockSchedule`, `parseClockSchedule` from `dsh-invest-executor-session-format`.
- Produces:
  - `type ClockErrorCode = 'invalid-schedule' | 'not-running' | 'stopped'`
  - `class ClockError extends Error { readonly code: ClockErrorCode; constructor(code, detail: string, options?: { cause?: unknown }) }`
  - `interface ResolvedSchedule { readonly schedule: ClockSchedule; nextAfter(after: number): number | undefined }`
  - `resolveSchedule(schedule: ClockSchedule, options: { readonly anchor: number }): ResolvedSchedule`
  - `const MAX_TIMER_DELAY_MS = 2_147_483_647`
- `resolveSchedule` first runs `parseClockSchedule(schedule)` (the creation parser from plan 01) and rethrows any failure as `ClockError('invalid-schedule', ...)`. `every` occurrences are `anchor + k * everyMs` with `k ≥ 1`; `nextAfter` returns the first occurrence strictly greater than `after`.
- `ResolvedSchedule.schedule` is the parsed schedule returned by `parseClockSchedule`: detached and frozen, deep-equal to the input but never rewritten (a bare `RRULE` is framed internally, not stored back).
- `src/index.ts` in this task only exports the names above; later tasks extend it. `ClockSchedule` is re-exported as a type, unchanged: `export type { ClockSchedule, ClockTickCause, ExecutorClockTick, ExecutorClockCoalesced } from 'dsh-invest-executor-session-format';`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { ClockError } from '../src/errors.ts';
import { resolveSchedule } from '../src/schedule.ts';

const every = (everyMs: number) => ({ kind: 'every' as const, everyMs });

it('advances an every schedule from its anchor', () => {
  const schedule = resolveSchedule(every(60_000), { anchor: 0 });
  expect(schedule.nextAfter(0)).toBe(60_000);
  expect(schedule.nextAfter(59_999)).toBe(60_000);
  expect(schedule.nextAfter(60_000)).toBe(120_000);
  expect(schedule.nextAfter(120_001)).toBe(180_000);
});

it('keeps the phase of a restarted every schedule', () => {
  const schedule = resolveSchedule(every(60_000), { anchor: 60_000 });
  expect(schedule.nextAfter(600_000)).toBe(660_000);
});

it('reports the schedule it resolved without rewriting it', () => {
  const input = every(1_000);
  const parsed = resolveSchedule(input, { anchor: 0 }).schedule;
  expect(parsed).toEqual(input);
  expect(Object.isFrozen(parsed)).toBe(true);
});

it('rejects a schedule the creation parser refuses', () => {
  expect(() => resolveSchedule({ kind: 'never' } as never, { anchor: 0 })).toThrow('invalid-schedule');
  expect(() => resolveSchedule(every(0), { anchor: 0 })).toThrow(ClockError);
  expect(() => resolveSchedule(every(1.5), { anchor: 0 })).toThrow('invalid-schedule');
  expect(() => resolveSchedule(every(60_000), { anchor: -1 })).toThrow('invalid-schedule');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/every.spec.ts`

Expected: FAIL — the package or `../src/schedule.ts` cannot be resolved.

- [ ] **Step 3: Declare the dependency edges and implement `errors.ts` + `schedule.ts`**

Plan 00 already created this package's `package.json`, `tsconfig.json`, `tsconfig.tests.json`, `vitest.config.ts` and a placeholder `src/index.ts`; its layout test allows only the two clock edges in `dependencies`. Replace the manifest's `dependencies`/`devDependencies` with the two real edges:

```json
{
  "name": "dsh-invest-executor-clock",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": { "types": "./src/index.ts", "import": "./src/index.ts" }
  },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json"
  },
  "dependencies": {
    "@deepseek-ai/dsh-util-time": "0.2.2-rc.3",
    "dsh-invest-executor-session-format": "workspace:*"
  },
  "devDependencies": {
    "@types/node": "^22.20.5",
    "typescript": "^7.0.2",
    "vitest": "^3.2.4"
  }
}
```

Do not touch the three configs plan 00 owns. Run `pnpm install` from the repo root: the lockfile must gain this importer and resolve `@deepseek-ai/dsh-util-time@0.2.2-rc.3` (it is older than the 24 h `minimumReleaseAge` floor). Do not add `@js-temporal/polyfill`: `Temporal` stays inside util-time.

`ClockError` sets `this.name = 'ClockError'`, `this.code = code`, `super(\`${code}: ${detail}\`, options)`.

`resolveSchedule`:

```ts
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

function parse(schedule: ClockSchedule): ClockSchedule {
  try {
    return parseClockSchedule(schedule);
  } catch (error) {
    throw new ClockError('invalid-schedule', error instanceof Error ? error.message : 'unreadable schedule', { cause: error });
  }
}

export function resolveSchedule(schedule: ClockSchedule, options: { readonly anchor: number }): ResolvedSchedule {
  const parsed = parse(schedule);
  const { anchor } = options;
  if (!Number.isSafeInteger(anchor) || anchor < 0) throw new ClockError('invalid-schedule', `anchor ${String(anchor)} is not a non-negative safe integer`);
  if (parsed.kind === 'every') {
    const step = parsed.everyMs;
    return {
      schedule: parsed,
      nextAfter: (after) => anchor + (Math.floor((after - anchor) / step) + 1) * step,
    };
  }
  // cron/rrule arrive in Task 2.
  throw new ClockError('invalid-schedule', `unsupported schedule kind ${parsed.kind}`);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/every.spec.ts`

Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-clock pnpm-lock.yaml
git commit -m "feat(executor): add clock package with every schedule"
```

---

### Task 2: Cron and RRULE through util-time

**Files:**
- Modify: `packages/core/dsh-invest-executor-clock/src/schedule.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/recurrence.spec.ts`

**Interfaces:**
- Produces the remaining `resolveSchedule` branches:
  - `cron`: `Cron.parse(expression, timeZone)`; a rejection becomes `ClockError('invalid-schedule', \`cron.${reason}: ${detail}\`)`; `nextAfter` converts the ISO occurrence with `Date.parse` (util-time returns canonical `...Z` ISO strings) and rejects a non-finite result.
  - `rrule`: `RRule.parse(normalized, { rejectIneffectiveSetPositions: true })`; when `rrule` has no `DTSTART` line, prepend `DTSTART:${basicUtc(anchor)}Z\n`, where `basicUtc` renders `YYYYMMDDTHHMMSS` in UTC from `anchor` (seconds precision; reject a non-representable anchor). A rejection becomes `ClockError('invalid-schedule', \`rrule.${reason}: ${detail}\`)`.
- Both branches return the parsed `schedule` object unchanged and a `nextAfter` that returns `undefined` on exhaustion (`rule.next` returned `undefined`).
- `Temporal` is not imported here: `Cron`/`RRule` own the calendar arithmetic, and their output is already a canonical UTC instant.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { resolveSchedule } from '../src/schedule.ts';

const base = Date.UTC(2026, 0, 1);

it('resolves cron occurrences in the schedule zone', () => {
  const schedule = resolveSchedule({ kind: 'cron', expression: '*/15 * * * *', timeZone: 'UTC' }, { anchor: 0 });
  expect(schedule.nextAfter(base)).toBe(base + 15 * 60_000);
  expect(schedule.nextAfter(base + 15 * 60_000)).toBe(base + 30 * 60_000);
});

it('reads the cron zone instead of UTC', () => {
  const schedule = resolveSchedule({ kind: 'cron', expression: '0 9 * * *', timeZone: 'America/New_York' }, { anchor: 0 });
  expect(schedule.nextAfter(base)).toBe(Date.UTC(2026, 0, 1, 14));
});

it('rejects a cron expression util-time refuses', () => {
  expect(() => resolveSchedule({ kind: 'cron', expression: 'not a cron', timeZone: 'UTC' }, { anchor: 0 })).toThrow('invalid-schedule');
  expect(() => resolveSchedule({ kind: 'cron', expression: '* * * * *', timeZone: 'Mars/Base' }, { anchor: 0 })).toThrow('invalid-schedule');
});

it('frames a bare RRULE with the schedule anchor', () => {
  const schedule = resolveSchedule({ kind: 'rrule', rrule: 'FREQ=MINUTELY;INTERVAL=5' }, { anchor: base });
  expect(schedule.nextAfter(base)).toBe(base + 5 * 60_000);
  expect(schedule.nextAfter(base + 5 * 60_000)).toBe(base + 10 * 60_000);
});

it('honors an explicit DTSTART in a two-line RRULE', () => {
  const schedule = resolveSchedule(
    { kind: 'rrule', rrule: 'DTSTART:20260101T000000Z\nRRULE:FREQ=DAILY' },
    { anchor: 0 },
  );
  expect(schedule.nextAfter(base)).toBe(Date.UTC(2026, 0, 2));
});

it('rejects an RRULE util-time refuses', () => {
  expect(() => resolveSchedule({ kind: 'rrule', rrule: 'FREQ=FORTNIGHTLY' }, { anchor: base })).toThrow('invalid-schedule');
  expect(() => resolveSchedule({ kind: 'rrule', rrule: 'FREQ=MINUTELY;INTERVAL=5' }, { anchor: -1 })).toThrow('invalid-schedule');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/recurrence.spec.ts`

Expected: FAIL — `unsupported schedule kind cron`.

- [ ] **Step 3: Implement the cron and rrule branches**

```ts
function epochOf(iso: string, kind: 'cron' | 'rrule'): number {
  const at = Date.parse(iso);
  if (!Number.isSafeInteger(at) || at < 0) throw new ClockError('invalid-schedule', `${kind} produced an unusable occurrence ${iso}`);
  return at;
}

function basicUtc(anchor: number): string {
  const iso = new Date(anchor).toISOString();           // 2026-01-01T00:00:00.000Z
  const digits = iso.slice(0, 19).replace(/[-:]/g, ''); // 20260101T000000
  if (!/^\d{8}T\d{6}$/.test(digits)) throw new ClockError('invalid-schedule', `anchor ${anchor} is not a four-digit-year instant`);
  return digits;
}
```

For cron: build `const parsed = Cron.parse(expression, timeZone)`; on `parsed.kind === 'rejected'` throw `ClockError('invalid-schedule', \`cron.${parsed.reason}: ${parsed.detail}\`)`; `nextAfter: (after) => { const next = parsed.rule.next(after); return next === undefined ? undefined : epochOf(next, 'cron') }`. `rule.next` throws `RangeError` for a non-representable `after`; let that propagate as a programming error (the clock only passes validated integers).

For rrule: `const expression = rrule.includes('DTSTART') ? rrule : \`DTSTART:${basicUtc(anchor)}Z\\n${rrule}\``; then `RRule.parse(expression, { rejectIneffectiveSetPositions: true })` and the same `next` mapping. Note `basicUtc(anchor)` must be computed before `RRule.parse`; an invalid anchor therefore fails as `invalid-schedule` even when the rule text is fine.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/recurrence.spec.ts`

Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-clock/src/schedule.ts packages/core/dsh-invest-executor-clock/tests/recurrence.spec.ts
git commit -m "feat(executor): resolve cron and rrule clock schedules"
```

---

### Task 3: Start, stop, `nextAt`, and the single capped timer

**Files:**
- Create: `packages/core/dsh-invest-executor-clock/src/clock.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/helpers/fake-time.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/lifecycle.spec.ts`
- Modify: `packages/core/dsh-invest-executor-clock/src/index.ts`

**Interfaces:**
- Consumes: `resolveSchedule`, `ClockError`, `ClockSchedule`.
- Produces:
  - `interface ClockTimers { setTimer(run: () => void, delayMs: number): unknown; clearTimer(handle: unknown): void }`
  - `interface ClockOptions { readonly now?: () => number; readonly timers?: ClockTimers; readonly maxTimerDelayMs?: number }`
  - `interface ClockStartOptions { readonly catchUp?: boolean; readonly lastTickAt?: number }`
  - `interface ClockHandlers { onTick(tick: ExecutorClockTick): void | Promise<void>; onCoalesced?(event: ExecutorClockCoalesced): void | Promise<void> }`
  - `interface Clock { readonly status: 'idle' | 'running' | 'stopped'; readonly nextAt: number | undefined; readonly schedule: ClockSchedule | undefined; start(schedule: ClockSchedule, handlers: ClockHandlers, options?: ClockStartOptions): void; stop(): Promise<void>; requestTick(cause?: 'bar' | 'manual'): void }`
  - `createClock(options?: ClockOptions): Clock`
- `start` is idempotent while `running` (the first schedule and handlers win) and throws `stopped` after stop. An invalid schedule throws `invalid-schedule` and leaves `status: 'idle'` with nothing armed.
- `nextAt` is the epoch of the next schedule occurrence, `undefined` before start, while stopping, and after stop.
- The default timer adapter is `setTimeout`/`clearTimeout`; when the returned handle has `unref`, call it so an armed timer never holds the process open.
- `stop()` is idempotent (one stable promise), clears the timer before awaiting, and is legal before `start()` (`status: 'stopped'` without any tick).
- `requestTick` exists from this task but only needs the running check; Task 4 adds coalescing.

- [ ] **Step 1: Write the failing test**

`tests/helpers/fake-time.ts` is created in this step:

```ts
import type { ClockTimers } from '../../src/clock.ts';

export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export interface FakeTime {
  readonly now: () => number;
  readonly timers: ClockTimers;
  readonly armed: () => readonly { at: number; delay: number }[];
  advance(ms: number): Promise<void>;
}

export function fakeTime(start = 1_000_000): FakeTime {
  let current = start;
  let id = 0;
  const jobs = new Map<number, { at: number; run: () => void }>();

  return {
    now: () => current,
    timers: {
      setTimer: (run, delay) => {
        const handle = ++id;
        jobs.set(handle, { at: current + delay, run });
        return handle;
      },
      clearTimer: (handle) => { jobs.delete(handle as number); },
    },
    armed: () => [...jobs.values()].map((job) => ({ at: job.at, delay: job.at - current })),
    async advance(ms) {
      const target = current + ms;
      await flush();
      for (;;) {
        const due = [...jobs.entries()]
          .filter(([, job]) => job.at <= target)
          .sort((left, right) => left[1].at - right[1].at)[0];
        if (due === undefined) break;
        const [handle, job] = due;
        jobs.delete(handle);
        current = job.at;
        job.run();
        await flush();
      }
      current = target;
      await flush();
    },
  };
}
```

```ts
import { expect, it } from 'vitest';
import { createClock } from '../src/clock.ts';
import { fakeTime } from './helpers/fake-time.ts';

const EVERY_MINUTE = { kind: 'every', everyMs: 60_000 } as const;

it('starts running, arms exactly one timer, and exposes nextAt', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];

  expect(clock.status).toBe('idle');
  expect(clock.nextAt).toBeUndefined();

  clock.start(EVERY_MINUTE, { onTick: (tick) => { ticks.push(tick); } });
  expect(clock.status).toBe('running');
  expect(clock.nextAt).toBe(1_060_000);
  expect(time.armed()).toEqual([{ at: 1_060_000, delay: 60_000 }]);

  await time.advance(60_000);
  expect(ticks).toEqual([
    { at: 1_060_000, scheduledAt: 1_060_000, cause: 'schedule', coalescedCount: 0, barCount: 0 },
  ]);
  expect(clock.nextAt).toBe(1_120_000);
  expect(time.armed()).toEqual([{ at: 1_120_000, delay: 60_000 }]);
});

it('caps a far delay and re-arms without emitting an early tick', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers, maxTimerDelayMs: 1_000 });
  const ticks: unknown[] = [];

  clock.start({ kind: 'cron', expression: '0 0 1 1 *', timeZone: 'UTC' }, { onTick: (tick) => { ticks.push(tick); } });
  expect(clock.nextAt).toBe(Date.UTC(1971, 0, 1));
  expect(time.armed()).toEqual([{ at: 1_001_000, delay: 1_000 }]);

  await time.advance(1_000);
  expect(ticks).toEqual([]);
  expect(clock.nextAt).toBe(Date.UTC(1971, 0, 1));
  expect(time.armed()).toEqual([{ at: 1_002_000, delay: 1_000 }]);
});

it('starts idempotently and stops with one stable promise', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];

  clock.start(EVERY_MINUTE, { onTick: (tick) => { ticks.push(tick); } });
  clock.start({ kind: 'every', everyMs: 1_000 }, { onTick: (tick) => { ticks.push(tick); } });
  expect(clock.nextAt).toBe(1_060_000);

  const first = clock.stop();
  const second = clock.stop();
  expect(second).toBe(first);
  await first;
  expect(clock.status).toBe('stopped');
  expect(clock.nextAt).toBeUndefined();
  expect(time.armed()).toEqual([]);
  expect(ticks).toEqual([]);
});

it('rejects an invalid schedule before arming anything', () => {
  const time = fakeTime();
  const clock = createClock({ now: time.now, timers: time.timers });

  expect(() => clock.start({ kind: 'cron', expression: 'not a cron', timeZone: 'UTC' }, { onTick: () => {} }))
    .toThrow('invalid-schedule');
  expect(clock.status).toBe('idle');
  expect(time.armed()).toEqual([]);
});

it('stops an idle clock and then refuses to start', async () => {
  const clock = createClock();
  await clock.stop();
  expect(clock.status).toBe('stopped');
  expect(() => clock.start(EVERY_MINUTE, { onTick: () => {} })).toThrow('stopped');
});

it('uses a timer handle that does not keep the process alive', () => {
  const clock = createClock();
  clock.start({ kind: 'every', everyMs: 60_000 }, { onTick: () => {} });
  expect(clock.status).toBe('running');
  void clock.stop();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/lifecycle.spec.ts`

Expected: FAIL — cannot resolve `../src/clock.ts`.

- [ ] **Step 3: Implement the state machine and timer**

Hold `status`, `nextAt`, `schedule`, `handlers`, `resolved`, `timer: unknown`, `stopping`, `stopPromise`, `busy`, `pending`, `active`, `lastAt = -1`, `restartAt`, `episodeReported`.

`arm()`:

```ts
private arm(): void {
  this.clearTimer();
  if (this.nextAt === undefined) return;
  const delay = Math.max(0, Math.min(this.nextAt - this.now(), this.maxTimerDelayMs));
  this.timer = this.timers.setTimer(this.onTimer, delay);
}

private onTimer = (): void => {
  this.timer = undefined;
  if (this.status !== 'running' || this.stopping || this.nextAt === undefined) return;
  const due = this.nextAt;
  const now = this.now();
  if (now < due) { this.arm(); return; }          // early fire: same occurrence
  this.nextAt = this.resolved!.nextAfter(Math.max(now, due));
  this.arm();
  const cause = due === this.restartAt ? 'restart' : 'schedule';
  this.restartAt = undefined;
  this.deliver(cause, due);
};
```

`start` resolves the schedule with `anchor = options.lastTickAt ?? now`, then (Task 5) decides catch-up; in this task it only arms `nextAfter(now)` and throws `invalid-schedule` when that is `undefined`. `stop` sets `stopping`, clears the timer, sets `nextAt` to `undefined`, drops `pending`, and awaits `active` before `status = 'stopped'`. `deliver`/`busy`/`requestTick` are completed in Task 4; for this task `deliver` runs `const run = this.run({ at: Math.max(now, this.lastAt + 1), scheduledAt, cause, coalescedCount: 0, barCount: cause === 'bar' ? 1 : 0 })`, and `run` sets `busy`, awaits `onTick` in `try/catch/finally`, records `lastAt`, and clears `busy`.

Add `export * from './clock.ts';` to `src/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/lifecycle.spec.ts`

Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-clock/src/clock.ts packages/core/dsh-invest-executor-clock/src/index.ts packages/core/dsh-invest-executor-clock/tests/helpers/fake-time.ts packages/core/dsh-invest-executor-clock/tests/lifecycle.spec.ts
git commit -m "feat(executor): run one capped clock timer per session"
```

---

### Task 4: `requestTick`, busy coalescing, and one `onCoalesced` per episode

**Files:**
- Modify: `packages/core/dsh-invest-executor-clock/src/clock.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/coalesce.spec.ts`

**Interfaces:**
- Produces:
  - `requestTick(cause: 'bar' | 'manual' = 'manual')`: `idle` → `ClockError('not-running')`; `stopped` or stopping → `ClockError('stopped')`; idle-and-not-busy → a tick with the given cause; busy + `bar` → folds into the pending tick; busy + `manual` → dropped (manual is never coalesced).
  - Busy bookkeeping: `pending = { scheduledAt, cause: 'schedule' | 'bar', count, bars }` (at most one), `count` is the number of folded requests, `bars` the number of folded `bar` requests.
  - After the active handler settles and the clock is still running, the pending tick starts with `coalescedCount: pending.count`, `barCount: pending.bars`, `scheduledAt: pending.scheduledAt`, `cause: pending.cause`.
  - `onCoalesced({ at, scheduledAt, cause, pendingCount })` fires at most once per busy tick episode (a tick is one episode: from its start until its handler settles); later folds in the same episode update the pending tick silently.
- A bar tick's `scheduledAt` and the coalesced event's `scheduledAt` are the arrival time (`now()`); a schedule tick's is the due occurrence.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createClock } from '../src/clock.ts';
import { fakeTime, flush } from './helpers/fake-time.ts';

const EVERY_MINUTE = { kind: 'every', everyMs: 60_000 } as const;

function hold() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

it('rejects requestTick before start and after stop', async () => {
  const time = fakeTime();
  const clock = createClock({ now: time.now, timers: time.timers });
  expect(() => clock.requestTick('bar')).toThrow('not-running');

  clock.start(EVERY_MINUTE, { onTick: () => {} });
  await clock.stop();
  expect(() => clock.requestTick()).toThrow('stopped');
});

it('opens a bar tick immediately when idle and folds repeats while busy', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];
  const coalesced: unknown[] = [];
  const first = hold();
  let calls = 0;

  clock.start(EVERY_MINUTE, {
    onTick: async (tick) => { ticks.push(tick); calls += 1; if (calls === 1) await first.promise; },
    onCoalesced: (event) => { coalesced.push(event); },
  });
  await time.advance(60_000);
  expect(ticks).toHaveLength(1);

  clock.requestTick('bar');
  clock.requestTick('bar');
  clock.requestTick();            // manual while busy is dropped
  expect(coalesced).toEqual([{ at: 1_060_000, scheduledAt: 1_060_000, cause: 'bar', pendingCount: 1 }]);
  expect(time.armed()).toEqual([{ at: 1_120_000, delay: 60_000 }]);

  first.release();
  await flush();
  expect(ticks).toHaveLength(2);
  expect(ticks[1]).toEqual({
    at: 1_060_001, scheduledAt: 1_060_000, cause: 'bar', coalescedCount: 2, barCount: 2,
  });
});

it('reports coalescing once per busy episode, not once per folded request', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const coalesced: unknown[] = [];
  const first = hold();
  const second = hold();
  let calls = 0;

  clock.start(EVERY_MINUTE, {
    onTick: async () => { calls += 1; if (calls === 1) await first.promise; if (calls === 2) await second.promise; },
    onCoalesced: (event) => { coalesced.push(event); },
  });
  await time.advance(60_000);

  clock.requestTick('bar');
  clock.requestTick('bar');
  clock.requestTick('bar');
  expect(coalesced).toHaveLength(1);

  first.release();
  await flush();
  clock.requestTick('bar');
  expect(coalesced).toHaveLength(2);
  expect(coalesced[1]).toEqual({ at: 1_060_000, scheduledAt: 1_060_000, cause: 'bar', pendingCount: 1 });

  second.release();
  await flush();
});

it('folds a due schedule occurrence into the busy tick', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];
  const first = hold();

  clock.start(EVERY_MINUTE, {
    onTick: async (tick) => { ticks.push(tick); if (ticks.length === 1) await first.promise; },
  });
  await time.advance(60_000);
  await time.advance(60_000);     // the schedule occurrence at 1_120_000 folds into the busy tick
  expect(ticks).toHaveLength(1);
  expect(time.armed()).toEqual([{ at: 1_180_000, delay: 60_000 }]);

  first.release();
  await flush();
  expect(ticks[1]).toEqual({
    at: 1_120_000, scheduledAt: 1_120_000, cause: 'schedule', coalescedCount: 1, barCount: 0,
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/coalesce.spec.ts`

Expected: FAIL — `requestTick` does not arm a tick and no coalesced event is emitted.

- [ ] **Step 3: Implement request and coalescing**

`requestTick` guards status (and `stopping`), then:

```ts
const now = this.now();
if (this.busy) {
  if (cause === 'manual') return;
  this.coalesce(cause, now);
  return;
}
this.deliver(cause, now, cause === 'bar' ? 1 : 0);
```

`coalesce(cause, scheduledAt)` keeps one pending record and increments counts; it emits only when `!this.episodeReported`:

```ts
const count = (this.pending?.count ?? 0) + 1;
const bars = (this.pending?.bars ?? 0) + (cause === 'bar' ? 1 : 0);
this.pending = { cause, scheduledAt, count, bars };
if (this.episodeReported) return;
this.episodeReported = true;
const event = { at: this.now(), scheduledAt, cause, pendingCount: count };
void Promise.resolve(this.handlers?.onCoalesced?.(event)).catch(() => {});
```

`run` sets `episodeReported = false` when the tick starts and, in `finally`, after clearing `busy`, starts the pending tick when `status === 'running' && !stopping`:

```ts
const pending = this.pending;
this.pending = undefined;
if (pending !== undefined && this.status === 'running' && !this.stopping) {
  this.deliver(pending.cause, pending.scheduledAt, pending.bars, pending.count);
}
```

`deliver(cause, scheduledAt, barCount = 0, coalescedCount = 0)` passes both counts into `run`, and `run` builds the tick with the monotonic `at`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/coalesce.spec.ts`

Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-clock/src/clock.ts packages/core/dsh-invest-executor-clock/tests/coalesce.spec.ts
git commit -m "feat(executor): coalesce busy clock ticks"
```

---

### Task 5: Restart catch-up, stop ordering, and the public surface

**Files:**
- Modify: `packages/core/dsh-invest-executor-clock/src/clock.ts`
- Modify: `packages/core/dsh-invest-executor-clock/src/index.ts`
- Create: `packages/core/dsh-invest-executor-clock/tests/restart.spec.ts`

**Interfaces:**
- Produces the start-time catch-up and the stop ordering:
  - With `options.lastTickAt` and `catchUp !== false`: `missed = resolved.nextAfter(lastTickAt)`; when `missed <= now()` the clock arms at `missed` (delay 0) and the first tick has `cause: 'restart'`, `scheduledAt: missed`. Exactly one such tick is possible; after it, `nextAt = nextAfter(now)`.
  - Without `lastTickAt` (or with `catchUp: false`): no catch-up; `nextAt = nextAfter(max(now, lastTickAt ?? now))`.
  - `nextAt === undefined` at start (exhausted rule) → `ClockError('invalid-schedule')`, `status: 'idle'`, nothing armed.
  - `stop()` clears the timer and `nextAt` before awaiting the active tick, drops any pending tick, keeps `status: 'running'` while waiting, then sets `stopped`.
- `src/index.ts` re-exports `src/errors.ts`, `src/schedule.ts`, `src/clock.ts` and the four session-format clock types (unchanged names).
- `requestTick`/`start` after `stop()` throw `stopped`; `stop()` before `start()` resolves and leaves `stopped`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import * as clockModule from '../src/index.ts';
import { ClockError } from '../src/errors.ts';
import { createClock } from '../src/clock.ts';
import { fakeTime, flush } from './helpers/fake-time.ts';

const EVERY_MINUTE = { kind: 'every', everyMs: 60_000 } as const;

function hold() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

it('catches up exactly one missed occurrence and then follows the schedule', async () => {
  const time = fakeTime(600_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];

  clock.start(EVERY_MINUTE, { onTick: (tick) => { ticks.push(tick); } }, { lastTickAt: 0 });
  expect(clock.nextAt).toBe(60_000);
  expect(time.armed()).toEqual([{ at: 600_000, delay: 0 }]);

  await time.advance(0);
  expect(ticks).toEqual([
    { at: 600_000, scheduledAt: 60_000, cause: 'restart', coalescedCount: 0, barCount: 0 },
  ]);
  expect(clock.nextAt).toBe(660_000);

  await time.advance(60_000);
  expect(ticks).toHaveLength(2);
  expect(ticks[1]).toEqual({ at: 660_000, scheduledAt: 660_000, cause: 'schedule', coalescedCount: 0, barCount: 0 });
});

it('does not catch up without a committed tick or when catch-up is off', async () => {
  const time = fakeTime(600_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];

  clock.start(EVERY_MINUTE, { onTick: (tick) => { ticks.push(tick); } });
  expect(clock.nextAt).toBe(660_000);
  await time.advance(0);
  expect(ticks).toEqual([]);

  const other = createClock({ now: time.now, timers: time.timers });
  other.start(EVERY_MINUTE, { onTick: () => {} }, { catchUp: false, lastTickAt: 0 });
  expect(other.nextAt).toBe(660_000);
});

it('rejects a schedule that can never fire again', () => {
  const time = fakeTime(Date.UTC(2026, 0, 2));
  const clock = createClock({ now: time.now, timers: time.timers });
  expect(() => clock.start(
    { kind: 'rrule', rrule: 'DTSTART:20260101T000000Z\nRRULE:FREQ=DAILY;COUNT=1' },
    { onTick: () => {} },
  )).toThrow('invalid-schedule');
  expect(clock.status).toBe('idle');
  expect(time.armed()).toEqual([]);
});

it('stop waits for the active tick and drops the pending one', async () => {
  const time = fakeTime(1_000_000);
  const clock = createClock({ now: time.now, timers: time.timers });
  const ticks: unknown[] = [];
  const running = hold();

  clock.start(EVERY_MINUTE, { onTick: async (tick) => { ticks.push(tick); await running.promise; } });
  await time.advance(60_000);
  clock.requestTick('bar');

  const stopping = clock.stop();
  expect(clock.status).toBe('running');
  expect(clock.nextAt).toBeUndefined();
  expect(time.armed()).toEqual([]);
  await flush();
  expect(ticks).toHaveLength(1);
  expect(() => clock.requestTick('bar')).toThrow('stopped');

  running.release();
  await stopping;
  expect(clock.status).toBe('stopped');
  expect(ticks).toHaveLength(1);
});

it('exports the clock surface without renaming the format types', () => {
  expect(clockModule.createClock).toBeTypeOf('function');
  expect(clockModule.ClockError).toBeTypeOf('function');
  expect(clockModule.resolveSchedule).toBeTypeOf('function');
  expect(new clockModule.ClockError('stopped', 'x')).toBeInstanceOf(ClockError);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/restart.spec.ts`

Expected: FAIL — no catch-up tick and `src/index.ts` has no surface.

- [ ] **Step 3: Implement catch-up, stop ordering, and exports**

At `start`, after resolving the schedule with `anchor = options.lastTickAt ?? now`:

```ts
const missed = options.catchUp === false || options.lastTickAt === undefined
  ? undefined
  : this.resolved.nextAfter(options.lastTickAt);
if (missed !== undefined && missed <= now) {
  this.restartAt = missed;
  this.nextAt = missed;
  this.arm();                       // delay 0
} else {
  const next = this.resolved.nextAfter(Math.max(now, options.lastTickAt ?? now));
  if (next === undefined) throw new ClockError('invalid-schedule', 'schedule has no future occurrence');
  this.nextAt = next;
  this.arm();
}
```

`status = 'running'` only after that succeeds; wrap the whole resolution in `try/catch` that restores `status = 'idle'`, clears `this.nextAt`, and rethrows. `stop()` as described (clear timer, `nextAt = undefined`, `pending = undefined`, await `active`, then `stopped`).

`src/index.ts`:

```ts
export * from './errors.ts';
export * from './schedule.ts';
export * from './clock.ts';
export type { ClockSchedule, ClockTickCause, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-session-format';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run tests/restart.spec.ts`

Expected: PASS — 5 tests.

Then run this package's suite and typecheck (still only this package):

Run: `pnpm --filter dsh-invest-executor-clock exec vitest run`

Expected: PASS (25 tests across five files).

Run: `pnpm --filter dsh-invest-executor-clock run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-clock
git commit -m "feat(executor): catch up once and stop the clock after its active tick"
```

---

## Cross-plan Dependencies (this plan does not modify them)

| Plan | Requirement |
|---|---|
| 00 workspace | Already creates the clock skeleton among 14 packages, with no dependency edge. Two follow-ups: its test `the clock skeleton ships no dependency edge of its own` must stop pinning that state once Task 1 adds the two edges (scope it to plan 00, or allow exactly `dsh-invest-executor-session-format` + `@deepseek-ai/dsh-util-time`); `pnpm-lock.yaml` gains the clock importer and `@deepseek-ai/dsh-util-time@0.2.2-rc.3`. |
| 01 session-format | Already supplies `ClockSchedule` (`every`/`cron`/`rrule`), the frozen `parseClockSchedule`/`resolveClockSchedule` helpers, `header.clock.schedule`, `ExecutorClockTick`, `ExecutorClockCoalesced`, `ClockTickCause`, and the 16-group/52-type registry. `rrule` is stored as a bare `FREQ=...` string in plan 01's example; this plan frames it with `DTSTART` from the clock anchor, so both bare and two-line values work. |
| 04/05 session + projection | The host that restarts a session must pass `snapshot.clock.lastTickAt` as `start(..., { lastTickAt })`; that is the only honest source of "what was already delivered". This plan never reads the log. |
| 08b core-executor-loop | The loop owns `clock/started|tick|coalesced|stopped`; this package only calls `onTick`/`onCoalesced`. `turn/start.trigger.tickSeq` is the loop's counter, not the clock's. |
| 14 wiring | Its **Prerequisites** section quotes a different clock API (`createExecutorClock(deps)` with an injected `append`, a `ClockTick.tickSeq`, `paused` status, and a synchronous catch-up tick). The authoritative surface is this plan's: `createClock({ now?, timers?, maxTimerDelayMs? })`, `start(schedule, handlers, { catchUp?, lastTickAt? })`, `stop(): Promise<void>`, `requestTick('bar'|'manual')`, `nextAt`, `status: idle|running|stopped`; the clock writes no events and defers every tick asynchronously. Plan 14 must be updated to create one clock per session and hand it to the loop; the host must not stop the clock behind the loop's back. |

## Out of Scope

- Writing `clock/*` events (the loop owns the log), reading the session header, and mapping `clock.schedule` into a header (plan 01/04).
- Strategy decisions, bar aggregation, and market snapshots (plan 08b).
- `pause`/`resume`, per-executor clocks, and a global clock — all rejected by the grilling decision.
- Cron time-zone inference: the zone is stored in the header schedule; a missing zone is invalid at the format layer, not guessed here.
