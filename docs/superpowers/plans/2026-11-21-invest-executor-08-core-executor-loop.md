# Executor Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the bar-close turn/step loop that drains the ComposeExecutor inbox, dispatches claimed actions to executors, and records ordered turn/step/venue events.

**Architecture:** `ExecutorLoop` owns a small state machine (`idle → running → stopped`). `onBarClose` opens a turn, claims `immediate` then `next-step` items (deferring `next-turn`), calls `executor.submit`, and closes the turn even on failure. It never decides strategy, never calls a provider directly, and never writes outside the injected event sink.

**Tech Stack:** TypeScript 7, Vitest 3, core executor contract and session-format events.

**Spec:** `docs/invest/index.html` §06/§11.2.

## Global Constraints

- Turn starts only from bar close; no user message starts a turn.
- One turn has ordered `turn/start`, zero or more `step/start`/`step/end`, then `turn/end`.
- `next-turn` items remain queued for the next turn; `immediate` and `next-step` are eligible.
- Same executor/account writes are serial; different executors may interleave.
- A failed executor call still closes the step/turn and emits `error/*`; it does not crash the loop.
- The loop must not import any provider package.
- The loop must not read LLM/agent types.

## Review Focus

- A rejected/unknown receipt must not leave a step open.
- An action for executor A must never be handed to executor B.
- `next-turn` items must survive one turn and be claimable next turn.
- A stop during a turn must finish/close the open turn before resolving stop.
- A duplicate bar delivery must not open two turns for the same close time.

---

### Task 1: State machine and turn brackets

**Files:**
- Create: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Create: `packages/core/dsh-invest-executor-loop/src/index.ts`
- Test: `packages/core/dsh-invest-executor-loop/tests/loop.spec.ts`

**Interfaces:**
- Produces:
  - `interface LoopBar { venue: string; instrument: string; closeTime: number }`
  - `interface LoopDeps { compose: ComposeExecutor; append: (event: ExecutorEvent) => Promise<void>; now?: () => number }`
  - `class ExecutorLoop { start(): void; stop(): Promise<void>; onBarClose(bar: LoopBar): Promise<void>; readonly status: 'idle'|'running'|'stopped' }`
  - `createExecutorLoop(deps): ExecutorLoop`
- `onBarClose` before `start()` throws `not-running`; repeated `closeTime` is ignored.

- [ ] **Step 1: Write the failing test**

```ts
it('opens and closes exactly one turn per bar close', async () => {
  const events: ExecutorEvent[] = [];
  const loop = createExecutorLoop({ compose: fakeCompose(), append: async (e) => { events.push(e); }, now: () => 1 });
  loop.start();
  await loop.onBarClose({ venue: 'binance', instrument: 'BTCUSDT', closeTime: 100 });
  expect(events.map((e) => e.type)).toEqual(['turn/start', 'turn/end']);
  await loop.onBarClose({ venue: 'binance', instrument: 'BTCUSDT', closeTime: 100 });
  expect(events).toHaveLength(2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement state/brackets**

Use a `Set<number>` of seen close times per loop instance. `turn/end` must be in `finally`. `stop()` awaits any active turn, sets `stopped`, and is idempotent.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/loop.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop
git commit -m "feat(executor): add loop turn lifecycle"
```

---

### Task 2: Claim and dispatch

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Test: `packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts`

**Interfaces:**
- `onBarClose` claims `immediate` then `next-step`, opens one `step/start` per item, and dispatches `compose.claim(...)` results; `next-turn` is not claimed.
- For each item: if target.kind is `compose`, call `compose.runOwn(call)`; otherwise find `compose.executors()` by target executor/account, call `executor.submit(call)`; append `venue/call` + `venue/result` or `error/error`, append `action/result`.
- Missing executor/account emits `error/*` and `action/result` with `status: 'rejected'`.

- [ ] **Step 1: Write the failing test**

```ts
it('claims next-step, defers next-turn, and dispatches to the right executor', async () => {
  const compose = fakeCompose({
    immediate: [item('a', 'e1')], nextStep: [item('b', 'e2')], nextTurn: [item('c', 'e1')],
  });
  const loop = createExecutorLoop({ compose, append });
  loop.start();
  await loop.onBarClose(bar);
  expect(compose.claimed).toEqual(['a', 'b']);
  expect(compose.ownRan).toEqual([]);
  expect(compose.executor('e1').submitted.map((x) => x.actionId)).toEqual(['a']);
  expect(compose.executor('e2').submitted.map((x) => x.actionId)).toEqual(['b']);
  expect(compose.claimed).not.toContain('c');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement claim/dispatch**

Order: `immediate` then `next-step`. Serialize by `executorId/accountId` using a per-key promise chain; different keys may overlap. Always close `step/end`. A thrown executor call becomes a rejected result and `error/error` with `retryable` from the error if present.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/dispatch.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/dispatch.spec.ts
git commit -m "feat(executor): claim and dispatch inbox actions"
```

---

### Task 3: Stop and failure containment

**Files:**
- Modify: `packages/core/dsh-invest-executor-loop/src/loop.ts`
- Test: `packages/core/dsh-invest-executor-loop/tests/stop.spec.ts`

**Interfaces:**
- `stop()` sets a cancel flag, waits for the active turn, and resolves after `turn/end`; `onBarClose` after stop rejects `stopped`.
- A provider throwing must not reject `onBarClose`; it records `error/error` + rejected `action/result` and closes the bracket.
- `status` is `stopped` after `stop`.

- [ ] **Step 1: Write the failing test**

```ts
it('closes the turn on executor failure and stops cleanly', async () => {
  const loop = createExecutorLoop({ compose: failingCompose(), append });
  loop.start();
  await loop.onBarClose(bar);
  expect(events.at(-1)?.type).toBe('turn/end');
  await loop.stop();
  expect(loop.status).toBe('stopped');
  await expect(loop.onBarClose(bar)).rejects.toThrow('stopped');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement stop/containment**

Use an `AbortController` per loop and one per active turn. In `finally`, append `turn/end`; if append fails, surface the append error after closing (do not swallow). `stop` waits for the active promise; a second call returns the same promise.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-loop exec vitest run tests/stop.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor-loop/src/loop.ts packages/core/dsh-invest-executor-loop/tests/stop.spec.ts
git commit -m "feat(executor): contain loop failures and stop cleanly"
```
