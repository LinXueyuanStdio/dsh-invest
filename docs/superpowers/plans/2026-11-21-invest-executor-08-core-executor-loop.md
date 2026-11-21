# Executor Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `dsh-invest-executor-loop` as a clock-driven turn/step loop: every clock tick opens one turn whose first step merges the BarInbox into a single `market/observation` per series and refreshes the `MarketObservationPort` snapshot, and whose remaining steps claim the ComposeExecutor's **own** inbox, then pump every executor's **own** inbox through `executor.pumpOne(authorize)` — one item, one step, risk/approval gate before execution — and close every step and the turn even on failure.

**Architecture:** `ExecutorLoop` subscribes to the injected per-session `Clock` (`onTick`/`onCoalesced`) and never reads bar close times. Bars only enter `onBar()`, which aggregates them in an in-memory `BarInbox` keyed by `(venue, instrument, timeframe)` and asks the clock for a `bar` tick. The loop is the sole writer of `clock/*`, `turn/*`, `step/*`, `market/observation`, `risk/assess` through `compose.append()`, and of `action/result` through `compose.recordResult()`. Executors are **not** independent loops: the turn calls `executor.pumpOne(authorize)` and the executor's worker writes its own `venue/*` events through the same serialized session writer that `compose.append` uses. The loop imports no provider and no market package, only the `MarketObservationPort` port it defines and the host adapts.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor` (contract + ComposeExecutor + `createExecutorWorker` + `nextInboxItem` + `actionCallOf`), `dsh-invest-executor-clock` (injected `Clock` + `ClockSchedule` types), Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §06 / §08.2 / §11.2, plus the grilling decisions that replaced bar-close turns with clock ticks and gave every Executor its own inbox.

**Spec delta:** the spec has been updated for the 2026-11-21 grilling: turns are clock ticks, bars only request `tick` through the loop's `BarInbox`, and each Executor holds its own inbox pumped by `executor.pumpOne(authorize)`. This plan implements that corrected shape.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- A turn starts **only** from a clock tick. `onBar` never opens a turn; it only aggregates and calls `clock.requestTick('bar')`. There is no bar-close listener, no `onBarClose`, and no timeframe dedupe.
- One tick is one turn. Before `turn/start` the loop writes `clock/tick` with the tick payload unchanged: `{ at, scheduledAt, cause, coalescedCount, barCount }`. `turn/start` carries only `{ turn, trigger: { kind: 'clock', tickSeq } }` — never `cause`, `bars`, or the counts.
- Every turn opens exactly one observe step (step 1) before any action: drain the `BarInbox`, read `MarketObservationPort.observe(series)` even on an empty tick, and write one aggregated `market/observation` per series that has bars or a snapshot. Never write `market/bar`.
- `BarInbox` is in-memory and keyed by `${venue}|${instrument}|${timeframe}`; it aggregates `first`, `last`, `high`, `low`, `count`, `volume` (plus `fromTime`/`toTime`) and is drained exactly once per tick. Bars do not survive a restart; a malformed bar is dropped, not counted.
- `MarketObservationPort` is defined here and adapted by the host. The loop keeps only quotes for series it asked for and only with a finite `last`; a thrown `observe` writes `error/error { code: 'market-observe-error', retryable: true }`, keeps the bar aggregates, closes the step as `error`, and still runs the turn's action steps.
- **Inbox ownership:** every Executor owns its inbox; ComposeExecutor owns the compose-level inbox. `compose.inbox()` is the only aggregate read. The loop reads it only through `compose.inbox()`/`executor.inbox()` and never constructs an item.
- **Claim order is fixed:** at turn start the loop snapshots `next-turn` — `compose.claim('next-turn')` for the compose inbox, then `executor.claim('next-turn')` for every executor in header order. It then claims and runs the compose's own `immediate` and `next-step` items, and finally pumps each executor in header order. A `next-turn` item submitted during a turn survives to the following turn.
- **Compose claims only its own actions.** The loop never calls `compose.claim` for an executor item; executor items are claimed by their executor inside `pumpOne` (or by the turn-start `claim('next-turn')`).
- **One step per item**, numbered after the observe step. Per executor, `pumpOne` is called sequentially until it returns `undefined`. Executors are pumped one after another in header order; there is no cross-executor overlap in this version (the old per-key chains are gone).
- **Risk/approval stay above the Executor.** The loop passes exactly one `authorize` function into `pumpOne`; the built-in gate writes `risk/assess` and awaits the approval gate. `deny` closes the step `denied`; `ask` closes it `pending` with the item still claimed and no `action/result`. A thrown executor call is contained, closes the step `error`, and never rejects the tick handler.
- **`venue/*` is written by the executor worker**, not by the loop: only the worker knows when the call starts. The worker's `append` must be the same serialized session writer `compose.append` uses; the loop never writes a second copy.
- Approval remains `pendingInteraction` + `action/result.approval`; the loop never writes `approval/*`. While an approval is pending, the item stays `claimed` and no `action/result` is appended.
- Unknown receipts are recorded as `action/result.status:'unknown'` and closed outside the loop; they do not leave a step open. A `queued` receipt from `pumpOne` is a contract violation and closes the step `error`.
- All loop writes (`append` and `recordResult`) go through one promise chain, so `clock/coalesced` can never interleave with a half-written turn and `seq` order equals the loop's order.
- `stop(reason)` sets `stopping`, aborts the turn's approval signal, stops the clock (which waits for the active tick), lets that turn close with `reason:'interrupted'` unless it already recorded `error`/`denied`/`pending`, then writes `clock/stopped { reason }` and becomes `stopped`. `stop()` is idempotent and returns one stable promise. After stop, `start` throws `stopped`, `onBar` returns `false`, and a late tick opens no turn.
- Turn reason precedence: `error` > `denied` > `pending` > `interrupted` > `heartbeat` (no action item) > `completed`.
- The loop writes only through `compose.append()` and `compose.recordResult()`; it does not append the same fact twice (a clock fact lives only in `clock/*`, an action result only in `action/result`, a venue fact only in `venue/*`).
- The log vocabulary does not grow: it stays at the 16 event groups / 52 first-class events plan 01 pins. `clock/*` remains the only scheduling group, `turn/start.trigger` remains `{ kind:'clock', tickSeq }`, and no `inbox/*`, `approval/*`, or `pump/*` event is introduced.
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change. Keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom).

## Review Focus

- A bar that arrives while a turn is busy must be coalesced by the clock and consumed by the next tick's observe step — never dropped, never double-counted, never written as a raw `market/bar`.
- A market port failure must not lose the drained bar aggregate and must not leave the observe step open.
- A compose action must never be handed to an executor, and an executor item must never be claimed by `compose.claim` or pumped by the wrong executor.
- Every `pumpOne` call is preceded by a step and followed by a step end; a rejected, failed, or pending receipt must not leave a step open.
- A `next-turn` item submitted during a turn must be claimable in the next turn and not before — for the compose inbox and for every executor inbox.
- A denied risk gate and a rejected/timed-out approval must not reach the venue; an `ask` must leave the item claimed and the turn `pending` with no `action/result`.
- An executor throw must become `venue/error` + `error/error` + a rejected `action/result`, and the tick must still resolve.
- A stop during a slow action must close that turn (`interrupted`) before `stop()` resolves, and a tick delivered after stop must not open a new turn.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/bars.ts` | In-memory `BarInbox`: validation, per-key aggregation, one-shot drain | — | `InboundBar`, `BarAggregate`, `BarInbox`, `barKey`, `createBarInbox` |
| `src/market.ts` | `MarketObservationPort` port types and the aggregate+quote merge | `bars.ts` | `MarketSeries`, `MarketQuote`, `MarketObservationPort`, `MarketObservation`, `observationKey`, `mergeObservation` |
| `src/loop.ts` | State machine, clock handlers, turn/step brackets, observe step, compose-own dispatch, executor pumps, authorize, stop | `bars.ts`, `market.ts`, `dsh-invest-executor`, `dsh-invest-executor-clock` | `LoopStatus`, `TurnReason`, `StepStatus`, `LoopError`, `LoopStartOptions`, `ApprovalRequest`, `RiskDecision`, `RiskGate`, `ApprovalGate`, `LoopDeps`, `ExecutorLoop`, `createExecutorLoop` |
| `src/index.ts` | Package surface; no logic | all above | re-exports |
| `tests/helpers/fake-compose.ts` | Real `ComposeExecutor` + real `createExecutorWorker` executors over one recording writer | `dsh-invest-executor` | `LoopCompose`, `LoopExecutor`, `loopCompose`, `call`, `targetOf`, `dataOf`, `lastTurn` |
| `tests/helpers/fake-clock.ts` | A `Clock` that records start/request/stop and lets a test emit ticks and coalesced events on demand | `dsh-invest-executor-clock` types | `FakeClock`, `fakeClock`, `StartedClock`, `flush` |
| `tests/loop.spec.ts` | Turn brackets from ticks, status, start/stop basics | helpers | — |
| `tests/bars.spec.ts` | `BarInbox` aggregation/validation, `onBar`, observation write, no `market/bar` | helpers | — |
| `tests/observe.spec.ts` | Port snapshot on empty ticks, merge, unrequested-quote drop, port failure | helpers | — |
| `tests/dispatch.spec.ts` | Turn-start claims, compose-own steps, executor pumps, one item per step, next-turn deferral | helpers | — |
| `tests/authorize.spec.ts` | Deny, ask/approved, ask/rejected, injected `ask`, fail-closed timeout, executor failure, business rejection | helpers | — |
| `tests/stop.spec.ts` | Coalesced/restart recording, stop waits for the turn, post-stop behavior, exports | helpers | — |
| `package.json` / `tsconfig.tests.json` | Workspace dependencies (`dsh-invest-executor`, `dsh-invest-executor-clock`) and test-project inclusion (plan 00 owns the skeleton) | — | — |

**Loop state and event rules pinned by this package**

| State | Trigger | Result |
|---|---|---|
| `idle` | `onBar` | returns `false`; nothing buffered |
| `idle` | `stop()` | resolves; no `clock/stopped` (the clock never started); `stopped` |
| `idle` | `start(schedule)` | `running`; `clock/started` written; repeated `start` while running is a no-op |
| `running` | tick | serialized turn; one `clock/tick` then one `turn/start` |
| `running` | `onBar` | buffers and calls `requestTick('bar')`; returns `true` |
| `running` | `stop(reason)` | aborts the approval signal, stops the clock, waits for the active turn, closes it, writes `clock/stopped`, then `stopped` |
| `stopped` | `start` / `stop` | throws `stopped` / resolves the same promise |
| `stopped` | tick / `onBar` | no turn / `false` |

| Turn outcome | Reason |
|---|---|
| a step errored, an executor call failed, or the market port threw | `error` |
| a risk deny or a rejected/timed-out approval, no error | `denied` |
| an `authorize` returned `ask` and the item stayed claimed, no error/deny | `pending` |
| stop requested while the turn was open, no error/deny/pending | `interrupted` |
| no action item at all (observe step only) | `heartbeat` |
| every step ok (including `unknown` and business-rejected receipts) | `completed` |

---

**Cross-package imports:** the host wiring imports `createExecutorLoop`; this package imports `ComposeExecutor`, `InboxItem`, `ActionCall`, `ActionTarget`, `ExecutorReceipt`, `Executor`, `ApprovalStamp`, `ApprovalRequest`, `AuthorizeDecision`, `PumpAuthorize`, `PendingExecutorEvent`, `actionCallOf`, `nextInboxItem` from `dsh-invest-executor`, and `Clock`, `ClockSchedule`, `ExecutorClockTick`, `ExecutorClockCoalesced` from `dsh-invest-executor-clock`. It imports no provider, session, projection, API, client, or LLM package.

**Write-shape note:** `error/error` carries `{ code, retryable }`; action attribution comes from the adjacent `action/result.actionId`, and from `venue/call.requestId` when a venue call happened. `risk/assess` follows plan 05's approval fold (`{ actionId, verdict, reason?, policy?, deadline? }`), which plan 01's `assertRiskAssess` now accepts. `step/end.status` may be `ok | denied | error | pending`; plan 01's `assertStepEvent` accepts `status`. `venue/call` may carry the optional `actionId`.

---

### Task 1: Clock-driven turn brackets and loop state

**Files:**
- Create: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/src/index.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/helpers/fake-compose.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/helpers/fake-clock.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/loop.spec.ts`
- Modify: `packages/core/dsh-invest-executor-loop/package.json` (add `dependencies`: `dsh-invest-executor`, `dsh-invest-executor-clock`, both `workspace:*`)
- Modify: `packages/core/dsh-invest-executor-loop/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ComposeExecutor`, `InboxItem`, `PendingExecutorEvent`, `actionCallOf` from `dsh-invest-executor`; `Clock`, `ClockSchedule`, `ExecutorClockTick`, `ExecutorClockCoalesced` from `dsh-invest-executor-clock`.
- Produces:
  - `type LoopStatus = 'idle' | 'running' | 'stopped'`
  - `type TurnReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'interrupted'`
  - `type StepStatus = 'ok' | 'denied' | 'error'`
  - `class LoopError extends Error { readonly code: 'stopped' }`
  - `interface LoopStartOptions { readonly catchUp?: boolean; readonly lastTickAt?: number; readonly tickSeq?: number }`
  - `interface LoopDeps { compose: ComposeExecutor; clock: Clock; now?: () => number }` (later tasks widen it)
  - `interface ExecutorLoop { readonly status: LoopStatus; start(schedule: ClockSchedule, options?: LoopStartOptions): void; stop(reason?: string): Promise<void> }`
  - `createExecutorLoop(deps: LoopDeps): ExecutorLoop`
- This task has no `BarInbox`/port yet; Task 2 widens `ExecutorLoop` with `onBar(bar: InboundBar): boolean` and `inbox(): readonly BarAggregate[]`.
- `start` forwards `{ catchUp, lastTickAt }` to `clock.start`, writes `clock/started { schedule, nextAt }` before any tick, and is idempotent while running (first start wins). An invalid schedule makes `clock.start` throw before `status` becomes `running`.
- Every tick is serialized on one turn chain, increments `turn` and `tickSeq` (base `options.tickSeq ?? 0`), and writes `clock/tick` → `turn/start` → the observe step bracket → `turn/end { reason:'heartbeat' }`.
- `src/index.ts` re-exports every public name above.

- [ ] **Step 1: Write the failing test**

`tests/helpers/fake-compose.ts` uses the **real** ComposeExecutor and the **real** worker from plan 07 over one recording writer, so every loop test proves the real inbox/claim/pump contract instead of a hand-written double:

```ts
import {
  createComposeExecutor, createExecutorWorker,
  type ActionCall, type ActionDescriptor, type ActionTarget, type ComposeExecutor,
  type Executor, type ExecutorReceipt, type OwnAction, type PendingExecutorEvent,
} from 'dsh-invest-executor';

export type RecordedEvent = PendingExecutorEvent & { readonly seq: number; readonly time: number };

export interface LoopExecutor extends Executor {
  readonly calls: readonly ActionCall[];
  respond?: (call: ActionCall) => Promise<ExecutorReceipt>;
}

export interface ExecutorSpec {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode?: 'paper' | 'live';
  readonly pluginId?: string;
  readonly kind?: string;
}

export interface LoopCompose {
  readonly compose: ComposeExecutor;
  readonly appended: RecordedEvent[];
  readonly executors: Readonly<Record<string, LoopExecutor>>;
}

export function call(name: string, target: ActionTarget, overrides: Partial<ActionCall> = {}): ActionCall {
  return { actionId: 'a1', name, actor: 'human', admission: 'next-step', target, args: {}, ...overrides };
}

export const targetOf = (executorId: string, accountId: string): ActionTarget => ({ kind: 'executor', executorId, accountId });

export function loopCompose(options: { executors?: readonly ExecutorSpec[]; ownActions?: readonly OwnAction[] } = {}): LoopCompose {
  const appended: RecordedEvent[] = [];
  const append = async (event: PendingExecutorEvent): Promise<void> => {
    appended.push({ ...event, seq: appended.length + 1, time: appended.length + 1 });
  };
  const specs = options.executors ?? [{ executorId: 'paper:binance:usdm', accountId: 'a1' }];
  const executors: Record<string, LoopExecutor> = {};
  const list: Executor[] = specs.map((spec) => {
    const state: { calls: ActionCall[]; respond?: (call: ActionCall) => Promise<ExecutorReceipt> } = { calls: [] };
    const worker = createExecutorWorker({
      executorId: spec.executorId,
      pluginId: spec.pluginId ?? 'binance',
      kind: spec.kind ?? 'perp',
      account: { accountId: spec.accountId, mode: spec.mode ?? 'paper', venue: spec.pluginId ?? 'binance', accountRef: `vault:${spec.accountId}` },
      actions: (): readonly ActionDescriptor[] => [
        { name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write', available: true },
        { name: 'order.cancel', owner: 'executor', inputSchema: {}, riskClass: 'write', available: true },
      ],
      append,
      execute: async (actionCall) => {
        state.calls.push(actionCall);
        return state.respond === undefined
          ? { requestId: `r-${state.calls.length}`, status: 'accepted' }
          : state.respond(actionCall);
      },
    });
    const executor: LoopExecutor = {
      ...worker,
      get calls() { return state.calls; },
      get respond() { return state.respond; },
      set respond(value) { state.respond = value; },
    };
    executors[spec.executorId] = executor;
    return executor;
  });
  const compose = createComposeExecutor({ ownActions: options.ownActions ?? [], executors: list, append });
  return { compose, appended, executors };
}

export const dataOf = (events: readonly RecordedEvent[], type: string): unknown[] =>
  events.filter((event) => event.type === type).map((event) => event.data);

export const lastTurn = (events: readonly RecordedEvent[]): unknown => events.at(-1)?.data;
```

`tests/helpers/fake-clock.ts` is also created in this step:

```ts
import type { ClockHandlers, Clock, ClockSchedule, ClockStartOptions, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-clock';

export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export interface StartedClock {
  readonly schedule: ClockSchedule;
  readonly options: ClockStartOptions | undefined;
}

export interface FakeClock extends Clock {
  readonly starts: readonly StartedClock[];
  readonly requests: readonly ('bar' | 'manual')[];
  readonly stopCalls: number;
  emit(tick: Partial<ExecutorClockTick> & Pick<ExecutorClockTick, 'cause'>): Promise<void>;
  emitCoalesced(event: ExecutorClockCoalesced): Promise<void>;
}

export function fakeClock(options: { nextAt?: number; schedule?: ClockSchedule } = {}): FakeClock {
  let handlers: ClockHandlers | undefined;
  let status: Clock['status'] = 'idle';
  let stopPromise: Promise<void> | undefined;
  let stopCalls = 0;
  const starts: StartedClock[] = [];
  const requests: ('bar' | 'manual')[] = [];
  const active = new Set<Promise<void>>();

  const clock: FakeClock = {
    get status() { return status; },
    get nextAt() { return options.nextAt; },
    get schedule() { return starts.at(-1)?.schedule ?? options.schedule; },
    start(schedule, next, startOptions) {
      starts.push({ schedule, options: startOptions });
      handlers = next;
      status = 'running';
    },
    requestTick(cause = 'manual') {
      if (status !== 'running') throw new Error('not-running');
      requests.push(cause);
    },
    stop() {
      if (stopPromise !== undefined) return stopPromise;
      stopCalls += 1;
      stopPromise = (async () => {
        await Promise.all([...active]);
        status = 'stopped';
      })();
      return stopPromise;
    },
    async emit(tick) {
      const full: ExecutorClockTick = { at: 0, scheduledAt: 0, coalescedCount: 0, barCount: 0, ...tick };
      const run = (async () => { await handlers!.onTick(full); })();
      active.add(run);
      try { await run; } finally { active.delete(run); }
    },
    async emitCoalesced(event) {
      await handlers!.onCoalesced?.(event);
    },
    starts,
    requests,
    get stopCalls() { return stopCalls; },
  };
  return clock;
}
```

```ts
import { expect, it } from 'vitest';
import { LoopError, createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;

it('opens one turn per clock tick and records an empty tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock({ nextAt: 1_000 });
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE);
  await clock.emit({ at: 1_000, scheduledAt: 1_000, cause: 'schedule' });

  expect(appended.map((event) => event.type)).toEqual([
    'clock/started', 'clock/tick', 'turn/start', 'step/start', 'step/end', 'turn/end',
  ]);
  expect(appended[0]?.data).toEqual({ schedule: SCHEDULE, nextAt: 1_000 });
  expect(appended[1]?.data).toEqual({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 0, barCount: 0 });
  expect(appended[2]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 1 } });
  expect(appended[3]?.data).toEqual({ turn: 1, step: 1 });
  expect(appended[4]?.data).toEqual({ turn: 1, step: 1, status: 'ok' });
  expect(appended[5]?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('numbers every turn and tick and starts idempotently', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE);
  loop.start(SCHEDULE);
  expect(clock.starts).toHaveLength(1);

  await clock.emit({ cause: 'schedule' });
  await clock.emit({ cause: 'schedule' });
  const starts = appended
    .filter((event) => event.type === 'turn/start')
    .map((event) => event.data);
  expect(starts).toEqual([
    { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } },
    { turn: 2, trigger: { kind: 'clock', tickSeq: 2 } },
  ]);
});

it('continues tickSeq from the start option', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  loop.start(SCHEDULE, { tickSeq: 7 });
  await clock.emit({ cause: 'manual' });
  expect(appended.find((event) => event.type === 'turn/start')?.data)
    .toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 8 } });
});

it('stops once, waits for the clock, and refuses to restart', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  expect(loop.status).toBe('idle');
  loop.start(SCHEDULE);
  expect(loop.status).toBe('running');

  const first = loop.stop('user');
  const second = loop.stop('user');
  expect(second).toBe(first);
  await first;

  expect(loop.status).toBe('stopped');
  expect(clock.stopCalls).toBe(1);
  expect(appended.at(-1)?.type).toBe('clock/stopped');
  expect(appended.at(-1)?.data).toEqual({ reason: 'user' });
  expect(() => loop.start(SCHEDULE)).toThrow(LoopError);
  expect(() => loop.start(SCHEDULE)).toThrow('stopped');
});

it('stops an idle loop without writing a clock event', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  await loop.stop();
  expect(loop.status).toBe('stopped');
  expect(appended).toEqual([]);
  expect(clock.stopCalls).toBe(1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`

Expected: FAIL — `../src/loop.ts` cannot be resolved.

- [ ] **Step 3: Implement the state machine and turn brackets**

Hold `status`, `handlers`, `started: Promise<void> | undefined`, `tickSeq`, `turn`, `writeChain: Promise<void>`, `turnChain: Promise<void>`, `stopping`, `stopPromise`, `now`.

```ts
private write(event: PendingExecutorEvent): Promise<void> {
  const next = this.writeChain.then(() => this.deps.compose.append(event));
  this.writeChain = next.catch(() => {});
  return next;
}

private readonly handlers: ClockHandlers = {
  onTick: (tick) => this.runTick(tick),
  onCoalesced: (event) => this.write({
    type: 'clock/coalesced',
    data: { at: event.at, scheduledAt: event.scheduledAt, cause: event.cause, pendingCount: event.pendingCount },
  }),
};

private runTick(tick: ExecutorClockTick): Promise<void> {
  if (this.status === 'stopped') return Promise.resolve();
  const run = this.turnChain.then(() => this.openTurn(tick));
  this.turnChain = run.catch(() => {});
  return run;
}

private async openTurn(tick: ExecutorClockTick): Promise<void> {
  const turn = ++this.turn;
  const tickSeq = ++this.tickSeq;
  const outcome = { error: false, denied: false, claimed: 0 };
  if (this.started !== undefined) await this.started;
  await this.write({ type: 'clock/tick', data: {
    at: tick.at, scheduledAt: tick.scheduledAt, cause: tick.cause,
    coalescedCount: tick.coalescedCount, barCount: tick.barCount,
  } });
  await this.write({ type: 'turn/start', data: { turn, trigger: { kind: 'clock', tickSeq } } });
  try {
    await this.observeStep(turn, 1, tick, outcome);
  } finally {
    await this.write({ type: 'turn/end', data: { turn, reason: this.reasonOf(outcome) } });
  }
}

private reasonOf(outcome: { error: boolean; denied: boolean; claimed: number }): TurnReason {
  if (outcome.error) return 'error';
  if (outcome.denied) return 'denied';
  if (this.stopping) return 'interrupted';
  if (outcome.claimed === 0) return 'heartbeat';
  return 'completed';
}
```

`start`:

```ts
start(schedule: ClockSchedule, options: LoopStartOptions = {}): void {
  if (this.status === 'stopped') throw new LoopError('stopped');
  if (this.status === 'running') return;
  this.tickSeq = options.tickSeq ?? 0;
  this.status = 'running';
  try {
    this.deps.clock.start(schedule, this.handlers, { catchUp: options.catchUp, lastTickAt: options.lastTickAt });
  } catch (error) {
    this.status = 'idle';
    throw error;
  }
  const nextAt = this.deps.clock.nextAt;
  if (nextAt === undefined) throw new Error('clock started without a next occurrence');
  this.started = this.write({
    type: 'clock/started',
    data: { schedule: this.deps.clock.schedule ?? schedule, nextAt },
  });
}
```

This task's `observeStep` only writes `step/start` then `step/end { status:'ok' }` and drains nothing. `stop`:

```ts
stop(reason = 'stopped'): Promise<void> {
  if (this.stopPromise !== undefined) return this.stopPromise;
  this.stopping = true;
  this.stopPromise = (async () => {
    await this.deps.clock.stop();
    if (this.started !== undefined) {
      await this.started;
      await this.write({ type: 'clock/stopped', data: { reason } });
    }
    this.status = 'stopped';
  })();
  return this.stopPromise;
}
```

Add the workspace dependencies, run `pnpm install` from the repo root, then let `src/index.ts` re-export `./loop.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`

Expected: PASS — 5 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-loop run typecheck`

Expected: PASS.

```bash
git add packages/core/dsh-invest-executor-loop pnpm-lock.yaml
git commit -m "feat(executor): drive loop turns from clock ticks"
```

---

### Task 2: `BarInbox`, `MarketObservationPort`, and the observe step

**Files:**
- Create: `packages/core/dsh-invest-executor-loop/src/bars.ts`
- Create: `packages/core/dsh-invest-executor-loop/src/market.ts`
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/bars.spec.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/observe.spec.ts`

**Interfaces:**
- Produces in `bars.ts`:
  - `interface InboundBar { venue: string; instrument: string; timeframe: string; time: number; open: number; high: number; low: number; close: number; volume?: number }`
  - `interface BarAggregate { key: string; venue: string; instrument: string; timeframe: string; first: number; last: number; high: number; low: number; count: number; volume: number; fromTime: number; toTime: number }`
  - `interface BarInbox { add(bar: InboundBar): boolean; drain(): readonly BarAggregate[]; peek(): readonly BarAggregate[] }`
  - `barKey(bar: Pick<InboundBar, 'venue' | 'instrument' | 'timeframe'>): string` → `${venue}|${instrument}|${timeframe}`
  - `createBarInbox(): BarInbox`
- Produces in `market.ts`:
  - `interface MarketSeries { venue: string; instrument: string; timeframe: string }`
  - `interface MarketQuote extends MarketSeries { at: number; last: number; changePct?: number }`
  - `interface MarketObservationPort { observe(series: readonly MarketSeries[]): Promise<readonly MarketQuote[]> | readonly MarketQuote[] }`
  - `interface MarketObservation { venue; instrument; timeframe; at; first; last; high; low; count; volume; changePct? }`
  - `observationKey(series: MarketSeries): string` (same `${venue}|${instrument}|${timeframe}` shape as `barKey`)
  - `mergeObservation(tickAt: number, aggregate: BarAggregate | undefined, quote: MarketQuote | undefined): MarketObservation | undefined`
- `ExecutorLoop` widens to `{ status; start(...); onBar(bar: InboundBar): boolean; stop(...); inbox(): readonly BarAggregate[] }`; `LoopDeps` widens to `{ compose; clock; observation?: MarketObservationPort; series?: () => readonly MarketSeries[]; now?: () => number }`.
- `add` returns `false` and changes nothing when a string is empty, `time` is not a non-negative safe integer, any of `open/high/low/close` is not finite and positive, `high < low`, or `volume` is present but not a finite non-negative number.
- `first` is the first accepted close in arrival order, `last` the newest close, `high`/`low` the extremes, `volume` the sum (absent volume counts as 0), `fromTime`/`toTime` the min/max bar time.
- `peek()` returns frozen aggregates in first-insertion key order; `drain()` returns them and empties the inbox.
- `onBar(bar)` buffers, then calls `clock.requestTick('bar')`, and returns `true`. It returns `false` while not `running` or while `stopping`, or when the bar is invalid. A `requestTick` failure (stop race) is swallowed: the bar stays buffered and `false` is returned.
- The observe step drains the inbox and writes one `market/observation` per aggregate; it never writes `market/bar`.
- `mergeObservation` returns `undefined` when neither side exists. Bars win the OHLC fields (`first/last/high/low/count/volume`); a quote-only series uses `quote.last` for all four prices with `count: 0`, `volume: 0`; `changePct` is taken from the quote when present.
- On each tick the loop calls `observe(series)` **even when the inbox is empty**; `series` defaults to `[]`. Quotes for keys that were not requested, or with a non-finite `last`, are dropped. A thrown `observe` writes `error/error { code:'market-observe-error', retryable:true }`, still writes the bar-only observations, marks the step `error`, and continues the turn.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, it } from 'vitest';
import { createBarInbox } from '../src/bars.ts';
import type { InboundBar } from '../src/bars.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;

const bar = (overrides: Partial<InboundBar> = {}): InboundBar => ({
  venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 0,
  open: 100, high: 101, low: 99, close: 100.5, volume: 2, ...overrides,
});

it('aggregates bars by venue, instrument, and timeframe', () => {
  const inbox = createBarInbox();
  expect(inbox.add(bar({ time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 }))).toBe(true);
  expect(inbox.add(bar({ time: 120_000, open: 102, high: 104, low: 101, close: 103, volume: 3 }))).toBe(true);
  expect(inbox.add(bar({ timeframe: '5m', time: 60_000, open: 50, high: 55, low: 49, close: 54, volume: undefined }))).toBe(true);

  expect(inbox.peek()).toEqual([
    { key: 'binance|BTCUSDT|1m', venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', first: 100, last: 103, high: 104, low: 99, count: 2, volume: 5, fromTime: 60_000, toTime: 120_000 },
    { key: 'binance|BTCUSDT|5m', venue: 'binance', instrument: 'BTCUSDT', timeframe: '5m', first: 50, last: 54, high: 55, low: 49, count: 1, volume: 0, fromTime: 60_000, toTime: 60_000 },
  ]);
});

it('drains each aggregate exactly once', () => {
  const inbox = createBarInbox();
  inbox.add(bar());
  expect(inbox.drain()).toHaveLength(1);
  expect(inbox.peek()).toEqual([]);
  expect(inbox.drain()).toEqual([]);
});

it('drops a bar whose price, range, or time is unusable', () => {
  const inbox = createBarInbox();
  expect(inbox.add(bar({ high: Number.NaN }))).toBe(false);
  expect(inbox.add(bar({ low: 0 }))).toBe(false);
  expect(inbox.add(bar({ close: Number.POSITIVE_INFINITY }))).toBe(false);
  expect(inbox.add(bar({ high: 99, low: 100 }))).toBe(false);
  expect(inbox.add(bar({ time: 1.5 }))).toBe(false);
  expect(inbox.add(bar({ volume: -1 }))).toBe(false);
  expect(inbox.add(bar({ instrument: '' }))).toBe(false);
  expect(inbox.peek()).toEqual([]);
});

it('buffers a bar, requests one bar tick, and writes only an observation', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  expect(loop.onBar(bar({ time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 }))).toBe(true);
  expect(clock.requests).toEqual(['bar']);
  expect(loop.inbox()).toHaveLength(1);

  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  expect(loop.inbox()).toEqual([]);
  expect(appended.some((event) => event.type === 'market/bar')).toBe(false);
  expect(appended.find((event) => event.type === 'market/observation')?.data).toEqual({
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 60_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2,
  });
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('drops bars while the loop is not running', async () => {
  const { compose } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  expect(loop.onBar(bar())).toBe(false);
  loop.start(SCHEDULE);
  await loop.stop();
  expect(loop.onBar(bar())).toBe(false);
  expect(clock.requests).toEqual([]);
});
```

`tests/observe.spec.ts`:

```ts
import { expect, it } from 'vitest';
import type { MarketSeries } from '../src/market.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const SERIES: MarketSeries = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m' };

it('reads the market port on an empty tick and writes a snapshot observation', async () => {
  const calls: MarketSeries[][] = [];
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: {
      observe: async (series) => {
        calls.push([...series]);
        return [{ ...series[0]!, at: 999, last: 68_000, changePct: 1.5 }];
      },
    },
  });

  loop.start(SCHEDULE);
  await clock.emit({ at: 1_000, scheduledAt: 1_000, cause: 'schedule' });

  expect(calls).toEqual([[SERIES]]);
  expect(appended.find((event) => event.type === 'market/observation')?.data).toEqual({
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 1_000,
    first: 68_000, last: 68_000, high: 68_000, low: 68_000, count: 0, volume: 0, changePct: 1.5,
  });
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('merges bars with the snapshot and drops a quote nobody asked for', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: {
      observe: async () => [
        { ...SERIES, at: 999, last: 68_000, changePct: 1.5 },
        { venue: 'binance', instrument: 'ETHUSDT', timeframe: '1m', at: 999, last: 3_000 },
      ],
    },
  });

  loop.start(SCHEDULE);
  loop.onBar({ ...SERIES, time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 });
  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  const observations = appended.filter((event) => event.type === 'market/observation').map((event) => event.data);
  expect(observations).toEqual([{
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 60_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2, changePct: 1.5,
  }]);
});

it('contains a market port failure but keeps the bars and closes the step', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: { observe: async () => { throw new Error('feed down'); } },
  });

  loop.start(SCHEDULE);
  loop.onBar({ ...SERIES, time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 });
  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  expect(appended.find((event) => event.type === 'error/error')?.data)
    .toEqual({ code: 'market-observe-error', retryable: true });
  expect(appended.filter((event) => event.type === 'market/observation')).toHaveLength(1);
  expect(appended.filter((event) => event.type === 'step/start')).toHaveLength(1);
  expect(appended.filter((event) => event.type === 'step/end')).toEqual([
    expect.objectContaining({ data: { turn: 1, step: 1, status: 'error' } }),
  ]);
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'error' });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/bars.spec.ts tests/observe.spec.ts`

Expected: FAIL — `../src/bars.ts` cannot be resolved.

- [ ] **Step 3: Implement `bars.ts`, `market.ts`, and the observe step**

`createBarInbox` keeps `Map<string, BarAggregate>`. `add` validates first (never partially mutates), then merges:

```ts
const previous = map.get(key);
map.set(key, previous === undefined
  ? { key, venue, instrument, timeframe, first: open, last: close, high, low, count: 1, volume: volume ?? 0, fromTime: time, toTime: time }
  : { ...previous, last: close, high: Math.max(previous.high, high), low: Math.min(previous.low, low), count: previous.count + 1, volume: previous.volume + (volume ?? 0), fromTime: Math.min(previous.fromTime, time), toTime: Math.max(previous.toTime, time) });
```

`peek`/`drain` map every value through `Object.freeze({ ...value })`; `drain` also clears the map.

`mergeObservation` is a pure function; `observationKey` delegates to `barKey` so the two key formats cannot drift. In `loop.ts`:

```ts
private async observeStep(turn: number, step: number, tick: ExecutorClockTick, outcome: { error: boolean; denied: boolean; claimed: number }): Promise<void> {
  await this.write({ type: 'step/start', data: { turn, step } });
  const aggregates = this.bars.drain();
  const series = this.deps.series?.() ?? [];
  const requested = new Map(series.map((one) => [observationKey(one), one]));
  const quotes = new Map<string, MarketQuote>();
  let status: StepStatus = 'ok';
  if (this.deps.observation !== undefined && series.length > 0) {
    try {
      for (const quote of await this.deps.observation.observe(series)) {
        if (!requested.has(observationKey(quote)) || !Number.isFinite(quote.last)) continue;
        quotes.set(observationKey(quote), quote);
      }
    } catch {
      outcome.error = true;
      status = 'error';
      await this.write({ type: 'error/error', data: { code: 'market-observe-error', retryable: true } });
    }
  }
  const aggregatesByKey = new Map(aggregates.map((one) => [one.key, one]));
  for (const key of new Set([...aggregatesByKey.keys(), ...requested.keys()])) {
    const observation = mergeObservation(tick.at, aggregatesByKey.get(key), quotes.get(key));
    if (observation !== undefined) await this.write({ type: 'market/observation', data: observation });
  }
  await this.write({ type: 'step/end', data: { turn, step, status } });
}
```

`onBar` holds `private readonly bars = createBarInbox()` and copies exactly `{ venue, instrument, timeframe, at: tick.at, first, last, high, low, count, volume }` into the observation; the internal `key`, `fromTime` and `toTime` never reach the log. Add `onBar`/`inbox` to the public surface through `src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/bars.spec.ts tests/observe.spec.ts`

Expected: PASS — 8 tests (5 bars, 3 observe).

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/bars.ts packages/core/dsh-invest-executor-loop/src/market.ts packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/bars.spec.ts packages/core/dsh-invest-executor-loop/tests/observe.spec.ts
git commit -m "feat(executor): observe bars and market snapshots once per tick"
```

---

### Task 3: Compose-own steps and executor pumps, one item per step

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts`

**Interfaces:**
- Produces inside `openTurn`, after the observe step, in this order:
  1. **Turn-start snapshot:** `this.ownNextTurn = compose.claim('next-turn')`; for every `summary` of `compose.executors()` resolve `compose.executorOf({ kind:'executor', executorId: summary.executorId, accountId: summary.accountId })` and call `executor?.claim('next-turn')`.
  2. **Compose-own steps:** `[ ...ownNextTurn, ...compose.claim('immediate'), ...compose.claim('next-step') ]`, one step per item, `compose.runOwn(actionCallOf(item))`.
  3. **Executor pumps:** in header order, for each resolved executor, `while (item = nextInboxItem(executor.inbox()))` → one step → `await executor.pumpOne()` → receipt handling. Task 4 changes that call to `pumpOne(this.authorize)`.
- `outcome.claimed += 1` per item step. Step numbers are assigned to every item in this order after the observe step (`2, 3, …`); one `step/start { turn, step }` and one `step/end { turn, step, status }` per item.
- A compose target never reaches an executor; an executor item is never returned by `compose.claim`.
- `pumpOne` is sequential per executor and executors are pumped sequentially in header order; `pumpOne` returning `undefined` ends that executor's loop. A `pending` step ends the executor's loop for this turn (the claimed item is retried on the next turn, never in a hot loop).
- A receipt is handled as: `queued` → contract violation, `error/error { code:'executor-not-pumped', retryable:false }`, step `error`; `pending` → step `pending`, no `action/result`; `failure` → `error/error { code, retryable }`, then `recordResult`, step `error`; `data.code === 'authorize-denied'` → step `denied`; everything else → `recordResult`, step `ok`.
- `recordResult` is serialized on the same write chain as `append`.
- A business rejection (`status:'rejected'` without `failure` and without `authorize-denied`) is a normal result: step `ok`, turn `completed`, no `error/error`.
- This task passes no `authorize` yet (the worker defaults to allow); Task 4 installs the real gate.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import type { ExecutorReceipt } from 'dsh-invest-executor';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const E1 = targetOf('e1', 'a1');
const E2 = targetOf('e2', 'a2');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('claims an executor next-turn item at turn start and pumps it before pending items', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await clock.emit({ cause: 'schedule' });

  await compose.submit(call('order.place', E1, { actionId: 'n', admission: 'next-turn' }));
  await compose.submit(call('order.place', E1, { actionId: 'i', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 's', admission: 'next-step' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['n', 'i', 's']);
  expect(dataOf(appended, 'step/start')).toEqual([
    { turn: 1, step: 1 },
    { turn: 2, step: 1 },
    { turn: 2, step: 2 },
    { turn: 2, step: 3 },
    { turn: 2, step: 4 },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 2, reason: 'completed' });
});

it('runs the compose own action first, then executors in header order', async () => {
  const ran: string[] = [];
  const { compose, appended, executors } = loopCompose({
    ownActions: [{
      descriptor: { name: 'compose.pause', owner: 'compose', inputSchema: {}, riskClass: 'write' },
      execute: () => { ran.push('pause'); return { status: 'accepted' as const }; },
    }],
    executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }, { executorId: 'paper:binance:spot', accountId: 'a2' }],
  });
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await compose.submit(call('order.place', E2, { actionId: 'b' }));
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'p' }));
  await clock.emit({ cause: 'schedule' });

  expect(ran).toEqual(['pause']);
  expect(executors.e1!.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(executors.e2!.calls.map((entry) => entry.actionId)).toEqual(['b']);
  expect(dataOf(appended, 'step/start').slice(1)).toEqual([
    { turn: 1, step: 2 },
    { turn: 1, step: 3 },
    { turn: 1, step: 4 },
  ]);
});

it('queues an executor submit without executing it until the clock turn', async () => {
  const { compose, executors } = loopCompose();
  const e1 = executors.e1!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  expect(e1.calls).toEqual([]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.owner, entry.status])).toEqual([['a', 'executor', 'pending']]);

  await clock.emit({ cause: 'schedule' });
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(compose.inbox()).toEqual([]);
});

it('keeps pumping one item per step until the executor inbox is empty', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 'b', admission: 'immediate' }));
  await compose.submit(call('order.place', E1, { actionId: 'c', admission: 'next-step' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a', 'b', 'c']);
  expect(dataOf(appended, 'step/start')).toHaveLength(4);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'ok' },
    { turn: 1, step: 3, status: 'ok' },
    { turn: 1, step: 4, status: 'ok' },
  ]);
});

it('defers a next-turn item submitted during a turn to the following turn', async () => {
  const { compose, executors } = loopCompose({
    executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }, { executorId: 'paper:binance:spot', accountId: 'a2' }],
  });
  const e1 = executors.e1!;
  const e2 = executors.e2!;
  const gate = deferred<ExecutorReceipt>();
  e1.respond = async () => gate.promise;

  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));

  const ticking = clock.emit({ cause: 'schedule' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await compose.submit(call('order.place', E2, { actionId: 'later', admission: 'next-turn' }));
  gate.resolve({ requestId: 'r', status: 'accepted' });
  await ticking;
  expect(e2.calls).toEqual([]);

  await clock.emit({ cause: 'schedule' });
  expect(e2.calls.map((entry) => entry.actionId)).toEqual(['later']);
});

it('treats a business rejection as a normal result, not an error', async () => {
  const { compose, appended, executors } = loopCompose();
  executors.e1!.respond = async () => ({ requestId: 'r', status: 'rejected', data: { reason: 'venue-limit' } });
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { reason: 'venue-limit' } },
  ]);
  expect(dataOf(appended, 'error/error')).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'ok' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'completed' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`

Expected: FAIL — no executor item is claimed or pumped; only the observe step exists.

- [ ] **Step 3: Implement the claims, the compose-own steps, and the pumps**

In `openTurn`'s `try` block, after the observe step:

```ts
await this.claimNextTurn();
await this.runOwnSteps(turn, steps, outcome);
await this.pumpExecutors(turn, steps, outcome);
```

with `const steps = { next: 1 }` created before the observe call, and `await this.observeStep(turn, steps.next++, tick, outcome)` (Task 2) so the first action step is `2`. The new methods are:

```ts
private ownNextTurn: readonly InboxItem[] = [];

private async claimNextTurn(): Promise<void> {
  this.ownNextTurn = this.deps.compose.claim('next-turn');
  for (const summary of this.deps.compose.executors()) {
    const executor = this.deps.compose.executorOf({
      kind: 'executor', executorId: summary.executorId, accountId: summary.accountId,
    });
    executor?.claim('next-turn');
  }
}

private async runOwnSteps(turn: number, steps: { next: number }, outcome: Outcome): Promise<void> {
  const items = [
    ...this.ownNextTurn,
    ...this.deps.compose.claim('immediate'),
    ...this.deps.compose.claim('next-step'),
  ];
  this.ownNextTurn = [];
  for (const item of items) {
    const step = steps.next++;
    outcome.claimed += 1;
    await this.write({ type: 'step/start', data: { turn, step } });
    let status: StepStatus = 'ok';
    try {
      await this.deps.compose.runOwn(actionCallOf(item));
    } catch {
      status = 'error';
      outcome.error = true;
      await this.write({ type: 'error/error', data: { code: 'own-action-error', retryable: false } });
    }
    await this.write({ type: 'step/end', data: { turn, step, status } });
  }
}

private async pumpExecutors(turn: number, steps: { next: number }, outcome: Outcome): Promise<void> {
  for (const summary of this.deps.compose.executors()) {
    const executor = this.deps.compose.executorOf({
      kind: 'executor', executorId: summary.executorId, accountId: summary.accountId,
    });
    if (executor === undefined) continue;
    for (;;) {
      const item = nextInboxItem(executor.inbox());
      if (item === undefined) break;
      const step = steps.next++;
      outcome.claimed += 1;
      await this.write({ type: 'step/start', data: { turn, step } });
      let receipt: ExecutorReceipt | undefined;
      try {
        receipt = await executor.pumpOne();
      } catch {
        outcome.error = true;
        await this.write({ type: 'error/error', data: { code: 'executor-pump-error', retryable: true } });
        await this.write({ type: 'step/end', data: { turn, step, status: 'error' } });
        break;
      }
      if (receipt === undefined) {
        await this.write({ type: 'step/end', data: { turn, step, status: 'ok' } });
        break;
      }
      const status = await this.handleReceipt(item, receipt, outcome);
      await this.write({ type: 'step/end', data: { turn, step, status } });
      if (status === 'pending') break;
    }
  }
}

private async handleReceipt(item: InboxItem, receipt: ExecutorReceipt, outcome: Outcome): Promise<StepStatus> {
  if (receipt.status === 'queued') {
    outcome.error = true;
    await this.write({ type: 'error/error', data: { code: 'executor-not-pumped', retryable: false } });
    return 'error';
  }
  if (receipt.status === 'pending') {
    outcome.pending = true;
    return 'pending';
  }
  if (receipt.failure !== undefined) {
    outcome.error = true;
    await this.write({ type: 'error/error', data: { code: receipt.failure.code, retryable: receipt.failure.retryable } });
    await this.recordResult(item.actionId, receipt, receipt.approval);
    return 'error';
  }
  const denied = authorizeDenied(receipt);
  if (denied) outcome.denied = true;
  await this.recordResult(item.actionId, receipt, receipt.approval);
  return denied ? 'denied' : 'ok';
}

private recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void> {
  const next = this.writeChain.then(() => this.deps.compose.recordResult(actionId, receipt, approval));
  this.writeChain = next.then(() => {}, () => {});
  return next;
}
```

`type Outcome = { error: boolean; denied: boolean; pending: boolean; claimed: number }`, `StepStatus` gains `'pending'`, `TurnReason` gains `'pending'`, and `reasonOf` checks `error` → `denied` → `pending` → `interrupted` → `heartbeat` → `completed`. Change `openTurn`'s outcome literal to `{ error: false, denied: false, pending: false, claimed: 0 }` and its `reasonOf` parameter type to `Outcome`. `authorizeDenied(receipt)` is a local helper: `receipt.status === 'rejected'` and `typeof receipt.data === 'object' && receipt.data !== null && (receipt.data as { code?: unknown }).code === 'authorize-denied'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`

Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts
git commit -m "feat(executor): pump each executor's own inbox once per clock turn"
```

---

### Task 4: Authorize, risk/approval, pending, and failure containment

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/authorize.spec.ts`

**Interfaces:**
- Produces:
  - `interface ApprovalRequest { policy: string; deadline: number; summary: string }` (re-exported from `dsh-invest-executor`)
  - `type RiskDecision = { verdict:'allow' } | { verdict:'deny'; reason: string } | { verdict:'ask'; request: ApprovalRequest }`
  - `type RiskGate = (item: InboxItem) => Promise<RiskDecision> | RiskDecision`
  - `type ApprovalGate = (request: ApprovalRequest, item: InboxItem, signal: AbortSignal) => Promise<ApprovalStamp>`
  - `LoopDeps` widens with `authorize?: PumpAuthorize; risk?: RiskGate; approval?: ApprovalGate`.
- `this.authorize = deps.authorize ?? ((item) => this.riskAuthorize(item))`; it is created once and passed to every `pumpOne`. An injected `authorize` is the Compose/host gate; when absent the loop builds the default gate from `risk`/`approval`.
- Default gate: no `risk` → `{ outcome:'allow' }` and no event. `allow` → `risk/assess { actionId, verdict:'allow' }` then allow. `deny` → `risk/assess { actionId, verdict:'deny', reason }` then deny. `ask` → `risk/assess { actionId, verdict:'ask', policy, deadline }`, await `approval` with the turn's `AbortSignal`; approved → allow **with the stamp**; rejected/timeout/gate throw → deny **with the stamp**.
- No approval gate, no turn signal, or an already-aborted signal → the timeout stamp `{ outcome:'timeout', decidedBy:'policy', decidedAt: now(), decisionSource:'timeout', policy: request.policy, deadline: request.deadline }`.
- An injected `authorize` returning `ask` is the **non-blocking** path: no execution, no `action/result`, item stays `claimed`, step `pending`, turn `pending`; the next turn re-runs the same gate on the claimed item.
- A thrown `executor.pumpOne` (a provider/append fault) writes `error/error { code:'executor-pump-error', retryable:true }` and closes the step `error`; it never rejects the tick.
- A receipt carrying `failure` (the worker caught a venue throw) writes `error/error { code, retryable }`, records the rejected result, and closes the step `error`.
- No `approval/*` event is ever appended.
- `stop()` aborts the turn's `AbortController` before awaiting the clock, so a waiting approval resolves to the timeout stamp and the turn closes.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import type { ApprovalStamp } from 'dsh-invest-executor';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const E1 = targetOf('e1', 'a1');
const APPROVED: ApprovalStamp = { outcome: 'approved', decidedBy: 'u', decidedAt: 2, decisionSource: 'human', policy: 'human-approval', deadline: 1000 };
const REJECTED: ApprovalStamp = { ...APPROVED, outcome: 'rejected' };
const REQUEST = { policy: 'human-approval', deadline: 1000, summary: 'order.place BTCUSDT' } as const;

it('denies before any venue call and ends the turn denied', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'deny', reason: 'limit' }), now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'venue/call')).toEqual([]);
  expect(dataOf(appended, 'risk/assess')).toEqual([{ actionId: 'a', verdict: 'deny', reason: 'limit' }]);
  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } },
  ]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'denied' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'denied' });
});

it('keeps pendingInteraction claimed until approval arrives, then dispatches once', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  let release!: (stamp: ApprovalStamp) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const approval = (_request: unknown, _entry: unknown, signal: AbortSignal) => new Promise<ApprovalStamp>((resolve) => {
    release = resolve;
    signal.addEventListener('abort', () => resolve({ ...REJECTED, outcome: 'timeout', decisionSource: 'timeout' }));
    markStarted();
  });

  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'ask', request: REQUEST }), approval, now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  const ticking = clock.emit({ cause: 'schedule' });
  await started;

  expect(compose.inbox().find((entry) => entry.actionId === 'a')?.status).toBe('claimed');
  expect(dataOf(appended, 'action/result')).toEqual([]);
  expect(dataOf(appended, 'risk/assess')).toEqual([{ actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 }]);
  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([{ turn: 1, step: 1, status: 'ok' }]);

  release(APPROVED);
  await ticking;
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(dataOf(appended, 'action/result')).toEqual([{ actionId: 'a', status: 'accepted', approval: APPROVED }]);
  expect(appended.some((event) => event.type.startsWith('approval/'))).toBe(false);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'completed' });
});

it('records a rejected approval and does not write the venue', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock,
    risk: async () => ({ verdict: 'ask', request: REQUEST }),
    approval: async () => REJECTED,
    now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'action/result')).toEqual([{
    actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'approval-rejected' }, approval: REJECTED,
  }]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'denied' });
});

it('leaves an injected ask pending and retries the claimed item next turn', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors.e1!;
  let decision: { outcome: 'ask'; request: typeof REQUEST } | { outcome: 'allow' } = { outcome: 'ask', request: REQUEST };
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, authorize: async () => decision, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));

  await clock.emit({ cause: 'schedule' });
  expect(e1.calls).toEqual([]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['a', 'claimed']]);
  expect(dataOf(appended, 'action/result')).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'pending' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'pending' });

  decision = { outcome: 'allow' };
  await clock.emit({ cause: 'schedule' });
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(dataOf(appended, 'action/result')).toEqual([{ actionId: 'a', status: 'accepted' }]);
  expect(lastTurn(appended)).toEqual({ turn: 2, reason: 'completed' });
});

it('fails closed when an ask has no approval gate', async () => {
  const { compose, appended, executors } = loopCompose();
  executors.e1!.respond = async () => ({ requestId: 'r', status: 'accepted' });
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'ask', request: REQUEST }), now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(executors.e1!.calls).toEqual([]);
  expect(dataOf(appended, 'action/result')).toEqual([{
    actionId: 'a',
    status: 'rejected',
    data: { code: 'authorize-denied', reason: 'approval-timeout' },
    approval: { outcome: 'timeout', decidedBy: 'policy', decidedAt: 1_000, decisionSource: 'timeout', policy: 'human-approval', deadline: 1000 },
  }]);
});

it('contains an executor failure and closes the step and turn', async () => {
  const { compose, appended, executors } = loopCompose();
  executors.e1!.respond = async () => { throw Object.assign(new Error('venue down'), { retryable: true }); };
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await expect(clock.emit({ cause: 'schedule' })).resolves.toBeUndefined();

  expect(dataOf(appended, 'venue/error')).toEqual([
    { requestId: 'req-e1-a', code: 'executor-error', retryable: true },
  ]);
  expect(dataOf(appended, 'error/error')).toEqual([{ code: 'executor-error', retryable: true }]);
  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { message: 'venue down' } },
  ]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'error' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'error' });
});

it('does not write risk/assess without a gate', async () => {
  const { compose, appended, executors } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(dataOf(appended, 'risk/assess')).toEqual([]);
  expect(executors.e1!.calls.map((entry) => entry.actionId)).toEqual(['a']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/authorize.spec.ts`

Expected: FAIL — `risk`/`approval`/`authorize` are ignored and no pending path exists.

- [ ] **Step 3: Implement the gate and the pending/failure paths**

`openTurn` creates `const abort = new AbortController()` and stores it as `this.abort` for the turn (cleared in `finally`); `stop()` calls `this.abort?.abort()` before `clock.stop()`. The constructor stores `this.authorize = deps.authorize ?? ((item) => this.riskAuthorize(item))`.

```ts
private async riskAuthorize(item: InboxItem): Promise<AuthorizeDecision> {
  if (this.deps.risk === undefined) return { outcome: 'allow' };
  const decision = await this.deps.risk(item);
  if (decision.verdict === 'deny') {
    await this.write({ type: 'risk/assess', data: { actionId: item.actionId, verdict: 'deny', reason: decision.reason } });
    return { outcome: 'deny', reason: decision.reason };
  }
  if (decision.verdict === 'allow') {
    await this.write({ type: 'risk/assess', data: { actionId: item.actionId, verdict: 'allow' } });
    return { outcome: 'allow' };
  }
  await this.write({ type: 'risk/assess', data: {
    actionId: item.actionId, verdict: 'ask', policy: decision.request.policy, deadline: decision.request.deadline,
  } });
  const approval = await this.approve(decision.request, item);
  return approval.outcome === 'approved'
    ? { outcome: 'allow', approval }
    : { outcome: 'deny', reason: `approval-${approval.outcome}`, approval };
}

private async approve(request: ApprovalRequest, item: InboxItem): Promise<ApprovalStamp> {
  const signal = this.abort?.signal;
  if (this.deps.approval === undefined || signal === undefined || signal.aborted) return this.timeoutStamp(request);
  try {
    return await this.deps.approval(request, item, signal);
  } catch {
    return this.timeoutStamp(request);
  }
}

private timeoutStamp(request: ApprovalRequest): ApprovalStamp {
  return { outcome: 'timeout', decidedBy: 'policy', decidedAt: this.now(), decisionSource: 'timeout', policy: request.policy, deadline: request.deadline };
}
```

The worker turns the `deny` decision into `data:{ code:'authorize-denied', reason }` and the `ask` decision into `{ status:'pending', data:{ code:'awaiting-approval', pendingInteraction: request } }`; `pumpOne` receives `this.authorize` instead of no argument. `handleReceipt` already sets `outcome.pending` for `pending`, and `reasonOf` returns `'pending'` before `'interrupted'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/authorize.spec.ts`

Expected: PASS — 7 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/authorize.spec.ts
git commit -m "feat(executor): gate each pumped item with risk and approval"
```

---

### Task 5: Coalesced and restart ticks, stop ordering, and the public surface

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Modify: `packages/core/dsh-invest-executor-loop/src/index.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/stop.spec.ts`

**Interfaces:**
- Produces:
  - `clock/coalesced` is written from the clock's callback with exactly `{ at, scheduledAt, cause, pendingCount }`; it may land between turn events and is never duplicated by the loop.
  - A coalesced tick still opens exactly one turn and its `clock/tick` carries the clock's `coalescedCount`/`barCount` unchanged.
  - `start(schedule, { lastTickAt, tickSeq })` forwards `lastTickAt` and `catchUp` to the clock, so a restart produces at most one `cause:'restart'` tick (the clock owns the arithmetic); the loop only records it.
  - `stop(reason)` aborts the turn's approval signal, awaits `clock.stop()` (which waits for the active tick), and writes `clock/stopped` after that turn's `turn/end`. `status` stays `running` until stop resolves.
  - A tick delivered after `stopped` opens no turn.
  - `src/index.ts` re-exports every public type and `createExecutorLoop`/`LoopError`.
- `stop()` while idle already writes no clock event (Task 1); this task pins the active-turn ordering and the late-tick guard.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import type { ExecutorReceipt } from 'dsh-invest-executor';
import * as loopModule from '../src/index.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { flush, fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const E1 = targetOf('e1', 'a1');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('records a coalesced event once and keeps the counts only on clock/tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  await clock.emitCoalesced({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', pendingCount: 2 });
  expect(appended.find((event) => event.type === 'clock/coalesced')?.data)
    .toEqual({ at: 1_000, scheduledAt: 1_000, cause: 'schedule', pendingCount: 2 });

  await clock.emit({ at: 1_200, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 2, barCount: 3 });
  const turns = appended.filter((event) => event.type === 'turn/start');
  expect(turns).toHaveLength(1);
  expect(turns[0]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 1 } });
  expect(appended.find((event) => event.type === 'clock/tick')?.data)
    .toEqual({ at: 1_200, scheduledAt: 1_000, cause: 'schedule', coalescedCount: 2, barCount: 3 });
});

it('forwards restart options and records one restart tick', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 600_000 });
  loop.start(SCHEDULE, { lastTickAt: 0, tickSeq: 5 });

  expect(clock.starts).toEqual([{ schedule: SCHEDULE, options: { catchUp: undefined, lastTickAt: 0 } }]);
  await clock.emit({ at: 600_000, scheduledAt: 60_000, cause: 'restart' });
  expect(appended.find((event) => event.type === 'clock/tick')?.data)
    .toEqual({ at: 600_000, scheduledAt: 60_000, cause: 'restart', coalescedCount: 0, barCount: 0 });
  expect(appended.find((event) => event.type === 'turn/start')?.data)
    .toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 6 } });
  expect(appended.filter((event) => event.type === 'turn/start')).toHaveLength(1);
});

it('waits for the active turn and closes it as interrupted before clock/stopped', async () => {
  const receipt = deferred<ExecutorReceipt>();
  const { compose, appended, executors } = loopCompose();
  executors.e1!.respond = async () => receipt.promise;

  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  const ticking = clock.emit({ cause: 'schedule' });
  await flush();
  expect(executors.e1!.calls.map((entry) => entry.actionId)).toEqual(['a']);

  const stopping = loop.stop('session-stopped');
  expect(loop.status).toBe('running');
  await flush();
  expect(appended.some((event) => event.type === 'clock/stopped')).toBe(false);

  receipt.resolve({ requestId: 'r', status: 'accepted' });
  await ticking;
  await stopping;

  expect(loop.status).toBe('stopped');
  const types = appended.map((event) => event.type);
  expect(types.at(-1)).toBe('clock/stopped');
  expect(types.at(-2)).toBe('turn/end');
  expect(appended.at(-1)?.data).toEqual({ reason: 'session-stopped' });
  expect(appended.find((event) => event.type === 'turn/end')?.data).toEqual({ turn: 1, reason: 'interrupted' });
  expect(dataOf(appended, 'step/end')).toHaveLength(2);
});

it('opens no turn for a tick delivered after stop', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await loop.stop();
  const before = appended.length;

  await clock.emit({ cause: 'schedule' });
  expect(appended).toHaveLength(before);
  expect(lastTurn(appended)).toEqual({ reason: 'stopped' });
});

it('exports the loop surface', () => {
  expect(loopModule.createExecutorLoop).toBeTypeOf('function');
  expect(loopModule.LoopError).toBeTypeOf('function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`

Expected: FAIL — no `clock/stopped` ordering assertion passes, stop resolves before the turn, `/src/index.ts` has no surface.

- [ ] **Step 3: Implement the remaining wiring and exports**

The coalesced write is already the `handlers.onCoalesced` body from Task 1; verify it writes exactly four fields. `start` already forwards `{ catchUp, lastTickAt }`; keep them explicit so the test's `toEqual` sees `catchUp: undefined`. `stop` aborts `this.abort` before `clock.stop()`. `runTick` already returns early when `status === 'stopped'`.

`src/index.ts`:

```ts
export * from './bars.ts';
export * from './market.ts';
export * from './loop.ts';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`

Expected: PASS — 5 tests.

Then run this package's suite and typecheck (still only this package):

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run`

Expected: PASS — 31 tests across six files (5 loop + 5 bars + 3 observe + 6 dispatch + 7 authorize + 5 stop).

Run: `pnpm --filter dsh-invest-executor-loop run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop
git commit -m "feat(executor): stop the clock-driven loop after its active turn"
```

---

## Cross-plan Dependencies (this plan does not modify them)

| Plan | Requirement |
|---|---|
| 00 workspace | The loop skeleton exists already; its `package.json` gains `dsh-invest-executor` and `dsh-invest-executor-clock` as `dependencies`, and the lockfile gains both links. |
| 01 session-format | `clock/*`, `turn/start`, `assertVenueCall.actionId`, `assertStepEvent.status`, and `assertRiskAssess` (`{ actionId, verdict, reason?, policy?, deadline? }`) now match this plan. `assertErrorEvent` accepts `{ code, retryable }`. |
| 04 session | The session creator writes `header.clock.schedule` (plan 01's `resolveSessionClock`); this loop starts from `header.clock.schedule`, never from `header.clock` itself and never from a bar timeframe. |
| 05 projection | Its `clock` fold exposes `lastTickAt`, which the host must pass as `start(schedule, { lastTickAt })`; `tickSeq` should continue from the last `turn/start.trigger.tickSeq` so a restarted session does not reuse tick numbers. Its `market/observation` fixture (`{ venue, instrument, timeframe, price }`) is not a fold input; the canonical payload here is the per-series aggregate above. Its `InboxItem` should gain `owner` (plan 07 extends it locally); its pending rows are what the restore injector consumes. |
| 07 core-executor | Supplies `Executor`, `nextInboxItem`, `createExecutorWorker` (claim/pump/venue events), `ComposeExecutor` (`inbox`, own-only `claim`, `executors`, `executorOf`, `runOwn`, `recordResult`, `append`), `actionCallOf`, `ExecutorReceipt`, `ApprovalStamp`, `ApprovalRequest`, `AuthorizeDecision`, `PumpAuthorize` exactly as used here. The worker's `append` must be the loop's serialized session writer, so `venue/*` and `step/*` cannot interleave out of order. |
| 08 clock | Supplies the injected `Clock` (`createClock`, `start(schedule, handlers, { catchUp, lastTickAt })`, `nextAt`, `schedule`) and re-exports `ClockSchedule`/`ExecutorClockTick`/`ExecutorClockCoalesced` from session-format. The loop owns `clock/*` and `tickSeq`; the clock never writes. |
| 14 wiring | Its **Prerequisites** section still quotes the bar-close loop (`LoopBar{closeTime}`, `BarInbox.push/latest/size`, `MarketObservationPort.observe(query)` returning `price: string`, and a retained `onBarClose`/`onTick` split). The authoritative surface is this plan's: `InboundBar{time, open, high, low, close, volume?}`, `BarInbox.add/drain/peek`, `MarketObservationPort.observe(series[]) → quotes[]`, `loop.start/onBar/stop`. Task 3's `executor-session-runtime.ts` must be updated to: create one clock (`createClock`) and one loop per session with the registry's `ComposeExecutor`, adapt `observe(series)` to the market service, supply `series()` from the session's subscriptions, call `loop.start(handle.header.clock.schedule, { lastTickAt: <projected clock.lastTickAt>, tickSeq })` on attach, forward every closed provider bar to `loop.onBar(bar)`, and call `loop.stop('session-closed')` on release *before* closing the compose executor. It must **not** call `compose.claim` for executor items or `executor.pumpOne` itself; the loop owns that. If the host owns risk/approval for more than the built-in gate, it passes one `authorize` through `LoopDeps`. |

## Out of Scope

- Bar-close detection, timeframe dedupe, and `wakeOn` whitelists: bars are just inbox entries and a `requestTick('bar')`; the agent/strategy decides whether a tick deserves an action.
- Strategy decisions, order sizing, and any provider protocol knowledge.
- Persisting the `BarInbox` or any executor inbox: memory-only; restart rebuilds from the projection's pending `action/call` rows.
- Cross-executor concurrency: executors are pumped one after another in header order; per-executor pumps are serial by construction.
- A second `market/*` fan-out: `market/bar` is never written by this loop; raw bars remain re-readable from the data source.
