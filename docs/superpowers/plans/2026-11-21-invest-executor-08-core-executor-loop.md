# Executor Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the bar-close turn/step loop that drains the ComposeExecutor inbox, applies the injected risk gate, routes claimed actions to the right executor, and records ordered turn/step/venue/risk events.

**Architecture:** `ExecutorLoop` owns a small state machine (`idle → running → stopped`). `onBarClose` opens one turn, claims `next-turn` at turn start, then `immediate`, then `next-step` (which also drains `inject`), runs one step per item, and closes every step and the turn even on failure. Executor calls are serialized per `executorId|accountId` but may overlap across keys. The loop never decides strategy, never calls a provider directly, and never writes outside `compose.append()`.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor` (contract + ComposeExecutor), Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §06/§11.2.

## Global Constraints

- A turn starts only from bar close; no user message, timer, or risk event starts a turn.
- One turn has ordered `turn/start`, zero or more `step/start`/`step/end` pairs, then `turn/end` in `finally`.
- `next-turn` is claimed only at the start of a turn; `immediate` next; `next-step` (plus `inject`) last. A `next-turn` item submitted during a turn survives to the following turn.
- One step per claimed item. Same `executorId|accountId` writes are serial; different keys may overlap.
- A failed executor call, a missing executor, a denied risk gate, or a rejected/timed-out approval still closes the step and the turn; it never rejects `onBarClose` and never crashes the loop.
- Approval is `pendingInteraction` + the `action/result.approval` field. The loop never writes `approval/*`; while waiting, the inbox item stays `claimed` and no `action/result` is appended.
- Unknown receipts are recorded as `action/result.status:'unknown'` and closed by reconcile outside the loop; they do not leave a step open.
- The loop writes only through `compose.append()` (turn/step/risk/venue/error) and `compose.recordResult()` (action result). It does not import a provider package, LLM, or agent type.
- Dedupe key is `(venue, instrument, timeframe, closeTime)`; a duplicate bar is ignored, a late bar is not replayed.
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- A rejected/unknown receipt must not leave a step open; `step/end` appears for every `step/start`.
- An action for executor A must never be handed to executor B; a missing target executor writes `error/error` and a rejected result.
- A `next-turn` item submitted during a turn must be claimable in the next turn and not before.
- A stop during a turn must finish and close the open turn before `stop()` resolves; `onBarClose` after stop rejects `stopped`.
- A duplicate bar delivery must not open a second turn for the same `(venue, instrument, timeframe, closeTime)`.
- A risk `ask` must keep the item visibly `claimed` and append no `action/result` until the approval decision.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/loop.ts` | State machine, bar dedupe, turn/step brackets, claim ordering, per-key serialization, risk/approval handling, stop | `dsh-invest-executor` types | `LoopBar`, `LoopStatus`, `TurnReason`, `StepStatus`, `ApprovalRequest`, `RiskDecision`, `RiskGate`, `ApprovalGate`, `LoopDeps`, `LoopError`, `ExecutorLoop`, `createExecutorLoop` |
| `src/index.ts` | Package surface; no logic | `loop.ts` | re-exports |
| `tests/helpers/fake-compose.ts` | In-memory ComposeExecutor + fake Executor used by every loop test | `dsh-invest-executor` types | `FakeCompose`, `FakeExecutor`, `fakeCompose`, `fakeExecutor`, `item`, `RecordedEvent` |
| `tests/loop.spec.ts` | Turn brackets, dedupe, status, start/stop basics | helper | — |
| `tests/dispatch.spec.ts` | Claim order, one step per item, own vs executor routing, next-turn deferral | helper | — |
| `tests/serialize.spec.ts` | Same-key serial, cross-key overlap, failure/unknown/missing executor containment | helper | — |
| `tests/risk.spec.ts` | Deny, ask/approved, ask/rejected, fail-closed timeout, no approval event | helper | — |
| `tests/stop.spec.ts` | Stop waits for the turn, abort during approval, idempotence, post-stop rejection | helper | — |
| `package.json` / `tsconfig.tests.json` | Workspace dependency (`dsh-invest-executor`) and test-project inclusion (plan 00 owns the two tsconfigs) | — | — |

**Loop state and event rules pinned by this package**

| State | Trigger | Result |
|---|---|---|
| `idle` | `onBarClose` | throws `LoopError('not-running')`; no event |
| `idle` | `start()` | `running`; idempotent while running |
| `running` | `onBarClose(bar)` | serialized turn; duplicate key ignored |
| `running` | `stop()` | aborts the active turn, waits for `turn/end`, then `stopped` |
| `stopped` | `onBarClose` / `start()` | throws `stopped` |
| `stopped` | `stop()` | resolves; second call returns the same promise |

| Turn outcome | Reason |
|---|---|
| no claimed item | `heartbeat` |
| every step ok (including `unknown` receipts) | `completed` |
| a risk deny or a rejected/timed-out approval, no error | `denied` |
| an executor throw or missing executor | `error` (wins over denied) |

---

**Cross-package imports:** only the host wiring imports `createExecutorLoop`; this package imports `ComposeExecutor`, `InboxItem`, `ActionCall`, `ExecutorReceipt`, and `ApprovalStamp` from `dsh-invest-executor`, and no provider/LLM/session package.


### Task 1: State machine, turn brackets, and bar dedupe

**Files:**
- Create: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/src/index.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/helpers/fake-compose.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/loop.spec.ts`
- Modify: `packages/core/dsh-invest-executor-loop/package.json` (add `dependencies."dsh-invest-executor": "workspace:*"`)
- Modify: `packages/core/dsh-invest-executor-loop/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ComposeExecutor`, `InboxItem`, `ActionTarget`, `ExecutorReceipt`, `ApprovalStamp`, `PendingExecutorEvent` from `dsh-invest-executor`.
- Produces:
  - `interface LoopBar { venue: string; instrument: string; timeframe: string; closeTime: number }`
  - `type LoopStatus = 'idle' | 'running' | 'stopped'`
  - `type TurnReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'interrupted'`
  - `type StepStatus = 'ok' | 'denied' | 'error'`
  - `class LoopError extends Error { readonly code: 'not-running' | 'stopped' }`
  - `interface ExecutorLoop { start(): void; stop(): Promise<void>; onBarClose(bar: LoopBar): Promise<void>; readonly status: LoopStatus }`
  - `createExecutorLoop(deps: LoopDeps): ExecutorLoop`
- `start()` is idempotent while `running`; after `stopped` it throws `stopped`.
- `onBarClose` before `start()` throws `not-running`; after `stop()` throws `stopped`.
- Duplicate key `${venue}|${instrument}|${timeframe}|${closeTime}` is ignored entirely (no turn). A different timeframe with the same closeTime is a different key.
- Each turn appends `turn/start { turn, trigger:'bar', bars:[bar] }` and, in `finally`, `turn/end { turn, reason }`.
- `stop()` is idempotent: the second call returns the same promise. Stopping while idle resolves immediately.
- Tasks 2–5 fill in steps; this task may append no steps and always end with `heartbeat`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorLoop, LoopError } from '../src/loop.ts';
import { fakeCompose } from './helpers/fake-compose.ts';

const BAR = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100 } as const;

it('opens and closes exactly one turn per unique bar close', async () => {
  const compose = fakeCompose();
  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  expect(loop.status).toBe('running');

  await loop.onBarClose(BAR);
  expect(compose.appended.map((event) => event.type)).toEqual(['turn/start', 'turn/end']);
  expect(compose.appended[0]?.data).toMatchObject({ turn: 1, trigger: 'bar', bars: [BAR] });
  expect(compose.appended[1]?.data).toMatchObject({ turn: 1, reason: 'heartbeat' });

  await loop.onBarClose(BAR);
  expect(compose.appended).toHaveLength(2);

  await loop.onBarClose({ ...BAR, timeframe: '5m' });
  expect(compose.appended.map((event) => event.type)).toEqual(['turn/start', 'turn/end', 'turn/start', 'turn/end']);
  expect(compose.appended[2]?.data).toMatchObject({ turn: 2 });
});

it('rejects before start and after stop', async () => {
  const loop = createExecutorLoop({ compose: fakeCompose(), now: () => 1000 });
  await expect(loop.onBarClose(BAR)).rejects.toMatchObject({ code: 'not-running' });

  loop.start();
  await loop.stop();
  expect(loop.status).toBe('stopped');
  await expect(loop.onBarClose(BAR)).rejects.toMatchObject({ code: 'stopped' });
  expect(() => loop.start()).toThrow(LoopError);
});

it('starts idempotently and stop is idempotent', async () => {
  const loop = createExecutorLoop({ compose: fakeCompose(), now: () => 1000 });
  loop.start();
  loop.start();
  expect(loop.status).toBe('running');

  const first = loop.stop();
  const second = loop.stop();
  expect(second).toBe(first);
  await first;
  expect(loop.status).toBe('stopped');
});
```

`tests/helpers/fake-compose.ts` is created in this step:

```ts
import type { ActionCall, ApprovalStamp, ComposeExecutor, Executor, ExecutorReceipt, ExecutorSummary, InboxItem, PendingExecutorEvent } from 'dsh-invest-executor';

export type RecordedEvent = PendingExecutorEvent & { readonly seq: number; readonly time: number };

export interface FakeExecutor extends Executor {
  readonly calls: ActionCall[];
  submitImpl?: (call: ActionCall) => Promise<ExecutorReceipt>;
}

export function fakeExecutor(executorId: string, accountId: string, mode: 'paper' | 'live' = 'paper'): FakeExecutor {
  const calls: ActionCall[] = [];
  const executor: FakeExecutor = {
    executorId,
    pluginId: 'binance',
    kind: 'perp',
    account: { accountId, mode, venue: 'binance', accountRef: `vault:${accountId}` },
    actions: () => [{ name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write', available: true }],
    submit: async (call) => {
      calls.push(call);
      return executor.submitImpl === undefined
        ? { requestId: `r-${calls.length}`, status: 'accepted' }
        : executor.submitImpl(call);
    },
    close: async () => {},
    calls,
  };
  return executor;
}

export interface FakeCompose extends ComposeExecutor {
  readonly appended: RecordedEvent[];
  readonly claimed: string[];
  readonly ownRan: string[];
  enqueue(item: InboxItem): void;
}

export function item(actionId: string, target: InboxItem['target'], overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    actionId,
    name: 'order.place',
    target,
    actor: 'human',
    admission: 'next-step',
    args: {},
    status: 'pending',
    seq: overrides.seq ?? 1,
    time: overrides.time ?? 1,
    ...overrides,
  };
}

export function fakeCompose(options: { executors?: Readonly<Record<string, Executor>> } = {}): FakeCompose {
  const queues: Record<string, InboxItem[]> = { immediate: [], 'next-step': [], 'next-turn': [], inject: [] };
  const items: InboxItem[] = [];
  const claimed = new Set<string>();
  const settled = new Set<string>();
  const appended: RecordedEvent[] = [];
  const claimedOrder: string[] = [];
  const ownRan: string[] = [];
  let counter = 0;

  function enqueue(input: InboxItem): void {
    items.push(input);
    queues[input.admission]!.push(input);
  }

  const compose: FakeCompose = {
    ownActions: () => [],
    actions: () => [],
    executors: (): readonly ExecutorSummary[] => Object.values(options.executors ?? {}).map((executor) => ({
      executorId: executor.executorId,
      pluginId: executor.pluginId,
      kind: executor.kind,
      mode: executor.account.mode,
      accountId: executor.account.accountId,
      venue: executor.account.venue,
      health: 'ok',
    })),
    executorOf: (target) => {
      if (target.kind !== 'executor') return undefined;
      const executor = options.executors?.[target.executorId];
      return executor?.account.accountId === target.accountId ? executor : undefined;
    },
    inbox: () => items
      .filter((entry) => !settled.has(entry.actionId))
      .map((entry) => ({ ...entry, status: claimed.has(entry.actionId) ? 'claimed' as const : 'pending' as const })),
    claim: (admission) => {
      const names = admission === 'next-step' ? ['next-step', 'inject'] : [admission];
      const eligible = names
        .flatMap((name) => queues[name] ?? [])
        .filter((entry) => !claimed.has(entry.actionId) && !settled.has(entry.actionId))
        .sort((left, right) => left.seq - right.seq);
      for (const entry of eligible) {
        claimed.add(entry.actionId);
        claimedOrder.push(entry.actionId);
      }
      return eligible.map((entry) => ({ ...entry, status: 'claimed' as const }));
    },
    submit: async (call) => {
      enqueue(item(call.actionId, call.target, { name: call.name, actor: call.actor, admission: call.admission, args: call.args }));
      return { actionId: call.actionId, status: 'queued' };
    },
    runOwn: async (call) => {
      ownRan.push(call.actionId);
      appended.push({ type: 'action/result', data: { actionId: call.actionId, status: 'accepted' }, seq: appended.length + 1, time: appended.length + 1 });
      settled.add(call.actionId);
      return { status: 'accepted' };
    },
    recordResult: async (actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp) => {
      appended.push({
        type: 'action/result',
        data: {
          actionId,
          status: receipt.status === 'accepted' || receipt.status === 'filled' ? 'accepted' : receipt.status,
          ...(receipt.data === undefined ? {} : { data: receipt.data }),
          ...(approval === undefined ? {} : { approval }),
        },
        seq: appended.length + 1,
        time: appended.length + 1,
      });
      settled.add(actionId);
    },
    append: async (event) => {
      appended.push({ ...event, seq: appended.length + 1, time: appended.length + 1 });
    },
    close: async () => {},
    appended,
    claimed: claimedOrder,
    ownRan,
    enqueue,
  };
  return compose;
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`
Expected: FAIL — `../src/loop.ts` cannot be resolved.

- [ ] **Step 3: Implement the state machine and brackets**

Keep `status`, `started`, `stopping`, `stopPromise`, `turnChain: Promise<void>`, `seenBars: Set<string>`, `turn = 0`, `abort: AbortController | undefined`. `onBarClose` computes the key and returns early when `seenBars.has(key)`; otherwise add it and chain:
```ts
const run = this.turnChain.then(() => this.runTurn(bar));
this.turnChain = run.catch(() => {});
return run;
```
`runTurn` appends `turn/start`, then `turn/end` in `finally` with `reason:'heartbeat'` for this task. `stop` sets `stopping`, aborts `abort`, awaits `turnChain`, sets `status='stopped'`, and stores the promise. Add the workspace dependency/test include, then `pnpm install` from the repo root.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-loop run typecheck`
Expected: PASS.

```bash
git add packages/core/dsh-invest-executor-loop
git commit -m "feat(executor): add loop turn lifecycle"
```

---

### Task 2: Claim ordering, one step per item, and routing

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts`

**Interfaces:**
- Produces within `runTurn`:
  - claim order: `next-turn` at turn start, then `immediate`, then `next-step` (which includes `inject`).
  - `dispatch(items)` assigns one step number per item, appends `step/start { turn, step }`, dispatches, and appends `step/end { turn, step, status }`.
  - Compose target → `compose.runOwn(actionCallOf(item))`; no venue event and no executor call.
  - Executor target → `compose.executorOf(item.target)`; if found, append `venue/call { requestId, executorId, accountId, mode, actionId }`, call `executor.submit(call)`, append `venue/result { requestId, status, latencyMs }`, then `compose.recordResult(actionId, receipt)`.
  - `requestId` is `req-${turn}-${step}`; `latencyMs` is `now() - startedAt` (0 when `now` is fixed).
- The turn's step counter resets to 0 each turn. Each `step/start` has a matching `step/end`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeCompose, fakeExecutor, item } from './helpers/fake-compose.ts';

const BAR = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100 } as const;
const E1 = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'e2', accountId: 'a2' } as const;

it('claims next-turn, then immediate, then next-step, and dispatches to the right executor', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const e2 = fakeExecutor('e2', 'a2', 'live');
  const compose = fakeCompose({ executors: { e1, e2 } });
  compose.enqueue(item('n', E1, { admission: 'next-turn', seq: 9 }));
  compose.enqueue(item('i', E1, { admission: 'immediate', seq: 8 }));
  compose.enqueue(item('s', E2, { admission: 'next-step', seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.claimed).toEqual(['n', 'i', 's']);
  expect(e1.calls.map((call) => call.actionId)).toEqual(['n', 'i']);
  expect(e2.calls.map((call) => call.actionId)).toEqual(['s']);
  expect(compose.appended.filter((event) => event.type === 'step/start')).toHaveLength(3);
  expect(compose.appended.filter((event) => event.type === 'step/end')).toHaveLength(3);
});

it('defers a next-turn item submitted during a turn to the following turn', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();

  await loop.onBarClose(BAR);
  compose.enqueue(item('later', E1, { admission: 'next-turn', seq: 1 }));
  await loop.onBarClose({ ...BAR, closeTime: 200 });

  expect(compose.claimed).toEqual(['later']);
  expect(e1.calls.map((call) => call.actionId)).toEqual(['later']);
});

it('routes a compose target to runOwn and never to an executor', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('p', { kind: 'compose' }, { name: 'compose.pause', admission: 'next-step', seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.ownRan).toEqual(['p']);
  expect(e1.calls).toEqual([]);
  expect(compose.appended.some((event) => event.type === 'venue/call')).toBe(false);
});

it('writes venue/call and venue/result around an executor call', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.appended.filter((event) => event.type === 'venue/call')[0]?.data).toMatchObject({ requestId: 'req-1-1', executorId: 'e1', accountId: 'a1', mode: 'paper', actionId: 'a' });
  expect(compose.appended.filter((event) => event.type === 'venue/result')[0]?.data).toMatchObject({ requestId: 'req-1-1', status: 'accepted', latencyMs: 0 });
  expect(compose.appended.at(-1)?.type).toBe('turn/end');
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'completed' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`
Expected: FAIL — the loop does not claim or dispatch.

- [ ] **Step 3: Implement claim/dispatch**

In `runTurn`, after `turn/start`, call `this.dispatch(compose.claim('next-turn'))`, then `this.dispatch(compose.claim('immediate'))`, then `this.dispatch(compose.claim('next-step'))`. `dispatch` assigns `step = ++this.step` for each item **before** starting work, then `await Promise.allSettled(items.map((entry, index) => this.runStep(entry, steps[index]!)))`. `runStep` uses `actionCallOf(item)` and wraps `step/end` in `finally`. A compose target calls `runOwn` only. This task may ignore failures (they are contained in Task 3), but `step/end` must still be appended.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts
git commit -m "feat(executor): claim and dispatch inbox actions"
```

---

### Task 3: Per-key serialization and failure containment

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/serialize.spec.ts`

**Interfaces:**
- Produces per-key chains `Map<string, Promise<void>>` keyed `executorId|accountId` (compose targets use `compose`). Each step awaits the previous promise for its key before calling the executor, but different keys start together.
- A thrown executor error appends `venue/error { requestId, code:'executor-error', retryable }` and `error/error { code:'executor-error', actionId, retryable, message }`, records a rejected `action/result`, marks the step `error`, and leaves the turn reason `error`.
- A missing executor target appends `error/error { code:'executor-missing', actionId, executorId, accountId }`, records a rejected result, and marks the step `error`.
- A receipt with `status:'unknown'` is recorded as `action/result.status:'unknown'`; the step is `ok` and the turn may be `completed`.
- `onBarClose` resolves even when steps fail; only `not-running`/`stopped` reject it.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeCompose, fakeExecutor, item } from './helpers/fake-compose.ts';
import type { ExecutorReceipt } from 'dsh-invest-executor';

const BAR = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100 } as const;
const E1 = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'e2', accountId: 'a2' } as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('serializes the same executor/account and overlaps different executors', async () => {
  const first = deferred<ExecutorReceipt>();
  const e1 = fakeExecutor('e1', 'a1');
  e1.submitImpl = async () => first.promise;
  const e2 = fakeExecutor('e2', 'a2');
  const second = deferred<ExecutorReceipt>();
  e2.submitImpl = async () => second.promise;

  const compose = fakeCompose({ executors: { e1, e2 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  compose.enqueue(item('b', E1, { admission: 'next-step', seq: 2 }));
  compose.enqueue(item('c', E2, { admission: 'next-step', seq: 3 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  const running = loop.onBarClose(BAR);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(e1.calls.map((call) => call.actionId)).toEqual(['a']);
  expect(e2.calls.map((call) => call.actionId)).toEqual(['c']);

  first.resolve({ requestId: 'r1', status: 'accepted' });
  second.resolve({ requestId: 'r2', status: 'accepted' });
  await running;
  expect(e1.calls.map((call) => call.actionId)).toEqual(['a', 'b']);
});

it('closes the step and turn on a thrown executor error', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  e1.submitImpl = async () => { throw Object.assign(new Error('venue down'), { retryable: true }); };
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await expect(loop.onBarClose(BAR)).resolves.toBeUndefined();

  expect(compose.appended.some((event) => event.type === 'step/end')).toBe(true);
  expect(compose.appended.find((event) => event.type === 'error/error')?.data).toMatchObject({ code: 'executor-error', actionId: 'a', retryable: true });
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ actionId: 'a', status: 'rejected' });
  expect(compose.appended.at(-1)?.type).toBe('turn/end');
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'error' });
});

it('contains an unknown receipt without leaving the step open', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  e1.submitImpl = async () => ({ requestId: 'r', status: 'unknown' });
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ actionId: 'a', status: 'unknown' });
  expect(compose.appended.filter((event) => event.type === 'step/end')).toHaveLength(1);
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'completed' });
});

it('writes executor-missing and a rejected result when the target executor is gone', async () => {
  const compose = fakeCompose({ executors: {} });
  compose.enqueue(item('a', E1, { seq: 1 }));
  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.appended.find((event) => event.type === 'error/error')?.data).toMatchObject({ code: 'executor-missing', actionId: 'a', executorId: 'e1', accountId: 'a1' });
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ actionId: 'a', status: 'rejected' });
  expect(compose.appended.filter((event) => event.type === 'step/end')).toHaveLength(1);
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'error' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/serialize.spec.ts`
Expected: FAIL — same-key calls overlap and failures escape.

- [ ] **Step 3: Implement serialization and containment**

Add `private readonly chains = new Map<string, Promise<void>>()`. In `runStep`, compute `key`; create `const previous = this.chains.get(key) ?? Promise.resolve();` and `const current = previous.then(() => this.dispatchOne(item, step)); this.chains.set(key, current.catch(() => {})); await current;`. Wrap executor dispatch in `try/catch`; never rethrow from `runStep`. Extract `retryable` only when it is a boolean on the error; use `error instanceof Error ? error.message : 'executor call failed'`. `recordResult` for a thrown call uses `{ requestId, status:'rejected', data:{ message } }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/serialize.spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/serialize.spec.ts
git commit -m "feat(executor): serialize per-key writes and contain failures"
```

---

### Task 4: Risk gate and approval without an approval event

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/tests/risk.spec.ts`

**Interfaces:**
- Produces:
  - `interface ApprovalRequest { policy: string; deadline: number; summary: string }`
  - `type RiskDecision = { verdict:'allow' } | { verdict:'deny'; reason: string } | { verdict:'ask'; request: ApprovalRequest }`
  - `type RiskGate = (item: InboxItem) => Promise<RiskDecision> | RiskDecision`
  - `type ApprovalGate = (request: ApprovalRequest, item: InboxItem, signal: AbortSignal) => Promise<ApprovalStamp>`
  - `interface LoopDeps { compose: ComposeExecutor; risk?: RiskGate; approval?: ApprovalGate; now?: () => number }`
- For each step, when `risk` is present, append `risk/assess { actionId, verdict, ...(reason or policy/deadline) }` before acting.
  - `allow` → dispatch.
  - `deny` → no dispatch; `recordResult` rejected with `data:{ reason }`; step `denied`; turn `denied`.
  - `ask` → append the ask, then await the approval gate with the turn signal. No `action/result` and no venue event while waiting; the inbox item stays `claimed` (`pendingInteraction`).
    - Approved → dispatch, then `recordResult(..., approval)`.
    - Rejected/timeout/gate throw → no dispatch; `recordResult` rejected with the approval; step `denied`; turn `denied`.
    - No approval gate → fail closed with `{ outcome:'timeout', decidedBy:'policy', decidedAt: now(), decisionSource:'timeout', policy, deadline }`.
- No `approval/*` event is ever appended.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeCompose, fakeExecutor, item } from './helpers/fake-compose.ts';
import type { ApprovalStamp } from 'dsh-invest-executor';

const BAR = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100 } as const;
const E1 = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;
const APPROVED: ApprovalStamp = { outcome: 'approved', decidedBy: 'u', decidedAt: 2, decisionSource: 'human', policy: 'human-approval', deadline: 1000 };
const REJECTED: ApprovalStamp = { ...APPROVED, outcome: 'rejected' };
const REQUEST = { policy: 'human-approval', deadline: 1000, summary: 'order.place BTCUSDT' } as const;

it('denies before any venue call and ends the turn denied', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  const loop = createExecutorLoop({ compose, risk: async () => ({ verdict: 'deny', reason: 'limit' }), now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(e1.calls).toEqual([]);
  expect(compose.appended.find((event) => event.type === 'risk/assess')?.data).toMatchObject({ actionId: 'a', verdict: 'deny', reason: 'limit' });
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ actionId: 'a', status: 'rejected' });
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'denied' });
});

it('keeps pendingInteraction claimed until an approval arrives, then dispatches once', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));

  let release!: (stamp: ApprovalStamp) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const approval = (_request: unknown, _entry: unknown, signal: AbortSignal) => new Promise<ApprovalStamp>((resolve) => {
    release = resolve;
    signal.addEventListener('abort', () => resolve({ ...REJECTED, outcome: 'timeout', decisionSource: 'timeout' }));
    markStarted();
  });

  const loop = createExecutorLoop({ compose, risk: async () => ({ verdict: 'ask', request: REQUEST }), approval, now: () => 1000 });
  loop.start();
  const running = loop.onBarClose(BAR);
  await started;

  expect(compose.inbox().find((entry) => entry.actionId === 'a')?.status).toBe('claimed');
  expect(compose.appended.some((event) => event.type === 'action/result')).toBe(false);
  expect(compose.appended.find((event) => event.type === 'risk/assess')?.data).toMatchObject({ verdict: 'ask', policy: 'human-approval', deadline: 1000 });
  expect(e1.calls).toEqual([]);

  release(APPROVED);
  await running;
  expect(e1.calls.map((call) => call.actionId)).toEqual(['a']);
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ actionId: 'a', status: 'accepted', approval: APPROVED });
  expect(compose.appended.some((event) => event.type.startsWith('approval/'))).toBe(false);
});

it('records a rejected approval and does not write the venue', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  const loop = createExecutorLoop({
    compose,
    risk: async () => ({ verdict: 'ask', request: REQUEST }),
    approval: async () => REJECTED,
    now: () => 1000,
  });
  loop.start();
  await loop.onBarClose(BAR);

  expect(e1.calls).toEqual([]);
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({ status: 'rejected', approval: REJECTED });
  expect(compose.appended.at(-1)?.data).toMatchObject({ reason: 'denied' });
});

it('fails closed when an ask has no approval gate', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  const loop = createExecutorLoop({ compose, risk: async () => ({ verdict: 'ask', request: REQUEST }), now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(e1.calls).toEqual([]);
  expect(compose.appended.find((event) => event.type === 'action/result')?.data).toMatchObject({
    status: 'rejected',
    approval: { outcome: 'timeout', decisionSource: 'timeout', policy: 'human-approval', deadline: 1000 },
  });
});

it('does not write risk/assess without a risk gate', async () => {
  const e1 = fakeExecutor('e1', 'a1');
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.onBarClose(BAR);

  expect(compose.appended.some((event) => event.type === 'risk/assess')).toBe(false);
  expect(e1.calls.map((call) => call.actionId)).toEqual(['a']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/risk.spec.ts`
Expected: FAIL — risk/approval are ignored.

- [ ] **Step 3: Implement the risk/approval pipeline**

Hold `activeAbort` per turn (`new AbortController()`), pass `activeAbort.signal` to `approval`. Append `risk/assess` before awaiting. For `ask`, call `approval` only when present; if the signal is already aborted, skip the gate and use the timeout stamp; normalize a thrown gate to the timeout stamp. After a decision, dispatch with `approval` so `recordResult` writes it. Track `denied` only for deny/rejected/timeout; an approved call uses normal step status. `pendingInteraction` needs no extra write: the item is already `claimed` and has no result.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/risk.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/risk.spec.ts
git commit -m "feat(executor): gate steps with risk and approval"
```

---

### Task 5: Stop, abort, and turn closure ordering

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Modify: `packages/core/dsh-invest-executor-loop/src/index.ts` (re-export the surface)
- Create: `packages/core/dsh-invest-executor-loop/tests/stop.spec.ts`

**Interfaces:**
- Produces:
  - `stop()` sets `stopping`, aborts the active turn, waits for the active turn chain, then sets `status='stopped'`; the returned promise is stable across calls.
  - `onBarClose` after stop rejects `stopped`; `start()` after stop throws `stopped`.
  - A stop during an executor call waits for that call to settle; then `step/end` and `turn/end` are appended before `stop()` resolves.
  - A stop during approval aborts the gate's signal; the gate resolves a timeout/rejected stamp and the step/turn close normally.
  - `stop()` while idle resolves and leaves `stopped`.
- `src/index.ts` re-exports all public types and `createExecutorLoop`/`LoopError`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import * as loopModule from '../src/index.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeCompose, fakeExecutor, item } from './helpers/fake-compose.ts';
import type { ApprovalStamp, ExecutorReceipt } from 'dsh-invest-executor';

const BAR = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100 } as const;
const E1 = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('waits for the in-flight turn and closes it before resolving stop', async () => {
  const receipt = deferred<ExecutorReceipt>();
  const e1 = fakeExecutor('e1', 'a1');
  e1.submitImpl = async () => receipt.promise;
  const compose = fakeCompose({ executors: { e1 } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));

  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  const running = loop.onBarClose(BAR);
  const stopping = loop.stop();
  expect(loop.status).toBe('running');

  receipt.resolve({ requestId: 'r', status: 'accepted' });
  await running;
  await stopping;

  expect(loop.status).toBe('stopped');
  expect(compose.appended.map((event) => event.type).at(-1)).toBe('turn/end');
  expect(compose.appended.filter((event) => event.type === 'step/end')).toHaveLength(1);
});

it('aborts an approval wait and still closes the turn', async () => {
  const compose = fakeCompose({ executors: { e1: fakeExecutor('e1', 'a1') } });
  compose.enqueue(item('a', E1, { admission: 'immediate', seq: 1 }));
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const loop = createExecutorLoop({
    compose,
    risk: async () => ({ verdict: 'ask', request: { policy: 'human-approval', deadline: 1000, summary: 'x' } }),
    approval: (_request, _entry, signal) => new Promise<ApprovalStamp>((resolve) => {
      const timeout = { outcome: 'timeout' as const, decidedBy: 'policy', decidedAt: 2, decisionSource: 'timeout' as const, policy: 'human-approval', deadline: 1000 };
      if (signal.aborted) { resolve(timeout); return; }
      signal.addEventListener('abort', () => resolve(timeout));
      markStarted();
    }),
    now: () => 1000,
  });
  loop.start();
  const running = loop.onBarClose(BAR);
  await started;
  const stopping = loop.stop();
  await running;
  await stopping;

  expect(loop.status).toBe('stopped');
  expect(compose.appended.at(-1)?.type).toBe('turn/end');
  expect(compose.appended.filter((event) => event.type === 'step/end')).toHaveLength(1);
});

it('stops while idle and rejects later bars', async () => {
  const compose = fakeCompose();
  const loop = createExecutorLoop({ compose, now: () => 1000 });
  loop.start();
  await loop.stop();
  expect(loop.status).toBe('stopped');
  await expect(loop.onBarClose(BAR)).rejects.toMatchObject({ code: 'stopped' });
  expect(() => loop.start()).toThrow('stopped');
});

it('exports the loop surface', () => {
  expect(loopModule.createExecutorLoop).toBeTypeOf('function');
  expect(loopModule.LoopError).toBeTypeOf('function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`
Expected: FAIL — `stop` resolves before the active turn and `/src/index.ts` is empty.

- [ ] **Step 3: Implement stop ordering and exports**

Set `stopping` before aborting. `stop()`:
```ts
if (this.stopPromise !== undefined) return this.stopPromise;
this.stopping = true;
this.activeAbort?.abort();
this.stopPromise = this.turnChain.then(() => { this.status = 'stopped'; });
return this.stopPromise;
```
`onBarClose` checks `stopping`/`status` before dedupe and rejects `stopped`. The turn's `finally` appends `turn/end` **before** the chain resolves. If appending `turn/end` fails, rethrow after attempting it (do not swallow). `src/index.ts` re-exports types and values.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/src/index.ts packages/core/dsh-invest-executor-loop/tests/stop.spec.ts
git commit -m "feat(executor): stop the loop after closing the turn"
```
