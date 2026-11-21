# Executor Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the only external adapter between agent/UI and ComposeExecutor: `listActions`, `submit`, and `inbox`.

**Architecture:** `ExecutorBridge` wraps a `ComposeExecutor`; it never imports an executor or provider. It maps compose-level results to a transport-neutral `BridgeResult` and preserves the target/owner variant from `compose.actions()`. The host API layer will adapt this interface; the client never calls the core directly.

**Tech Stack:** TypeScript 7, Vitest 3, core executor and session-format types.

**Spec:** `docs/invest/index.html` §03.5.4/§07.4/§11.2 I9.

## Global Constraints

- Bridge is the only external adapter; it calls only `compose.actions()`, `compose.submit()`, and `compose.inbox()`.
- Bridge does not hold an action registry, does not know providers, and does not append logs.
- `submit` requires a target; compose-level and executor-level targets are both allowed.
- Bridge must never auto-select an executor/account.
- Bridge returns a stable error code for rejected submissions; it does not throw raw provider errors.

## Review Focus

- A missing target must return `missing-target`, not pick the first executor.
- A target for an unknown/foreign executor must return `foreign-target`.
- `listActions()` must preserve per-executor variants and owner/target fields.
- `inbox()` must be a snapshot, not a live mutable array.
- Bridge must not expose executor actions that Compose did not aggregate.

---

### Task 1: Bridge contract and listActions

**Files:**
- Create: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/src/index.ts`
- Test: `packages/api/dsh-invest-executor-bridge/tests/bridge.spec.ts`

**Interfaces:**
- Produces:
  - `type BridgeResult = { ok: true; actionId: string; status: 'queued' } | { ok: false; code: 'missing-target'|'foreign-target'|'rejected'|'closed'; message: string }`
  - `interface ExecutorBridge { listActions(): readonly ActionListing[]; submit(call: ActionCall): Promise<BridgeResult>; inbox(): readonly InboxItem[] }`
  - `createExecutorBridge(compose: ComposeExecutor): ExecutorBridge`
- `listActions` returns a frozen copy; `inbox` returns a frozen copy.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorBridge } from '../src/bridge.ts';

it('lists the compose union and returns frozen snapshots', () => {
  const bridge = createExecutorBridge(fakeCompose({ actions: [listing('order.place', 'e1')] }));
  const actions = bridge.listActions();
  expect(actions).toHaveLength(1);
  expect(Object.isFrozen(actions)).toBe(true);
  expect(Object.isFrozen(bridge.inbox())).toBe(true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/bridge.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the bridge**

Use `compose.actions()`/`inbox()`; do not import `dsh-invest-executor` runtime beyond types. A `ComposeError` with `code` maps to `BridgeResult`; unknown errors become `rejected`. Freeze copies with `Object.freeze([...])`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/bridge.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge
git commit -m "feat(executor): add external action bridge"
```

---

### Task 2: Submit validation and result mapping

**Files:**
- Modify: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Test: `packages/api/dsh-invest-executor-bridge/tests/submit.spec.ts`

**Interfaces:**
- `submit` rejects `missing-target` when `target` is absent, `foreign-target` when Compose rejects the target, and maps a queued result to `{ ok: true, actionId, status: 'queued' }`.
- It must not call `compose.submit` for a missing target.

- [ ] **Step 1: Write the failing test**

```ts
it('does not auto-pick an executor', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  expect(await bridge.submit({ ...call, target: undefined as never })).toMatchObject({ ok: false, code: 'missing-target' });
  expect(compose.submits).toHaveLength(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement validation**

Check real field presence, not truthiness. Do not mutate the call; pass it through unchanged. Map compose `foreign-target`/`unknown-action` to the bridge code.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/tests/submit.spec.ts
git commit -m "feat(executor): reject missing bridge targets"
```
