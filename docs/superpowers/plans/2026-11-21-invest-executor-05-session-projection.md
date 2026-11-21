# Executor Session Projection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure, in-memory projections that turn executor-session events into inbox, orders, fills, positions, accounts, approvals, reconcile, portfolio, and view snapshots.

**Architecture:** A projection is a pure reducer keyed by event type. The registry composes reducers in a fixed order and produces one `ExecutorSessionSnapshot` with `asOfSeq`. Projections never write, never call a venue, and never derive `compose.actions()`. The package consumes only the session-format event types.

**Tech Stack:** TypeScript 7, Vitest 3, no runtime dependencies.

**Spec:** `docs/invest/index.html` §08.3/§11.1.

## Global Constraints

- `compose.actions()` is a capability catalog, not a projection; never derive it here.
- Inbox is derived from `action/call` + state; claim is not an event.
- Orders/fills are keyed by `clientOrderId`/`fillId`; duplicates never create a second row.
- Positions/portfolio are grouped by `executorId`/`accountId`; paper/live never merge.
- Approval is derived from pending action calls and `action/result.approval`; it is not an `approval/*` event.
- unknown only closes through `order/reconciled`; projections do not invent status transitions.

## Review Focus

- An action targeting executor A must not appear in executor B's inbox.
- A duplicate `fillId` must not double-count position or portfolio.
- A paper account and a live account with the same symbol must remain separate.
- A result without approval must not remove an unrelated pending approval.
- Replaying a prefix must produce the same snapshot as folding the full log up to that seq.

---

### Task 1: Projection contract and registry

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/projection.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-projection/tests/projection.spec.ts`

**Interfaces:**
- Produces:
  - `interface Projection<T> { initialState(): T; apply(state: T, event: ExecutorEvent): T }`
  - `interface ProjectionRegistry { register<T>(name: string, projection: Projection<T>): () => void }`
  - `class ProjectionError extends Error { code: 'duplicate' | 'unknown' }`
  - `createProjectionRegistry(): ProjectionRegistry`
- `register` returns a disposer; duplicate names throw; the disposer is idempotent.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createProjectionRegistry } from '../src/projection.ts';

it('registers once and disposes idempotently', () => {
  const r = createProjectionRegistry();
  const dispose = r.register('x', { initialState: () => 0, apply: (s) => s + 1 });
  expect(() => r.register('x', { initialState: () => 0, apply: (s) => s })).toThrow('duplicate');
  dispose(); dispose();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the registry**

Use a `Map` of name → projection. The disposer deletes only if the stored projection is still the same instance (prevents a stale disposer removing a replacement). Do not execute projections in this task.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection
git commit -m "feat(executor): add projection registry"
```

---

### Task 2: Inbox and trade projections

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/inbox.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/trades.ts`
- Test: `packages/session/dsh-invest-executor-session-projection/tests/inbox-trades.spec.ts`

**Interfaces:**
- Produces:
  - `InboxProjection` state: `{ items: InboxItem[] }`; `InboxItem = { actionId; name; target; actor; admission; status: 'pending'|'claimed'|'settled'; result?: 'accepted'|'rejected'|'unknown' }`.
  - `TradeProjection` state: `{ orders: Record<string, OrderView>; fills: Record<string, FillView>; positions: Record<string, PositionView> }`, keyed by `executorId + accountId + clientOrderId` / `fillId`.
- Reducers consume `action/call`, `action/result`, `order/*`, `fill/*`, `position/snapshot`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { projectInbox } from '../src/inbox.ts';

it('groups inbox by target and never invents a claim event', () => {
  const state = projectInbox([
    ev(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' }, args: {} }),
    ev(2, 'action/call', { actionId: 'b', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'e2', accountId: 'a2' }, args: {} }),
    ev(3, 'action/result', { actionId: 'a', status: 'accepted' }),
  ]);
  expect(state.byExecutor.e1.map((i) => i.actionId)).toEqual(['a']);
  expect(state.byExecutor.e2.map((i) => i.actionId)).toEqual(['b']);
  expect(state.items.find((i) => i.actionId === 'a')?.status).toBe('settled');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/inbox-trades.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement inbox and trade folds**

Use immutable maps/arrays; ignore unknown fields. `action/result` updates only the matching `actionId`. `fill/*` dedupes by `fillId`; position keys include executor/account/instrument/mode. Portfolio is folded separately in Task 3.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/inbox-trades.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/inbox.ts packages/session/dsh-invest-executor-session-projection/src/trades.ts packages/session/dsh-invest-executor-session-projection/tests/inbox-trades.spec.ts
git commit -m "feat(executor): project inbox and trade state"
```

---

### Task 3: Snapshot, approval, and reconcile folds

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/snapshot.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/approvals.ts`
- Test: `packages/session/dsh-invest-executor-session-projection/tests/snapshot.spec.ts`

**Interfaces:**
- Produces:
  - `projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot` with `asOfSeq`, `inbox`, `orders`, `fills`, `positions`, `accounts`, `approvals`, `reconcile`, `portfolio`.
  - `ExecutorSessionSnapshot` is readonly; `asOfSeq` is the last applied `seq` or 0.
  - `approvals` is derived from pending action calls + result approval; no separate event.
  - `portfolio` aggregates per executor/account into a display-only total; no write target.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps unknown open until reconciled and approval attaches to its action', () => {
  const events = [
    ev(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' }, args: {} }),
    ev(2, 'action/result', { actionId: 'a', status: 'rejected', approval: { outcome: 'rejected', decidedBy: 'u', decisionSource: 'human', policy: 'human-approval', deadline: 1 } }),
    ev(3, 'order/intent', { clientOrderId: 'c1', executorId: 'e1', accountId: 'a1', mode: 'paper', status: 'unknown' }),
  ];
  const s = projectExecutorSession(events);
  expect(s.approvals[0]?.outcome).toBe('rejected');
  expect(s.orders.c1?.status).toBe('unknown');
  const closed = projectExecutorSession([...events, ev(4, 'order/reconciled', { clientOrderId: 'c1', diff: [] })]);
  expect(closed.orders.c1?.status).toBe('reconciled');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/snapshot.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the aggregate fold**

Compose inbox, trade, account, approval, reconcile, and portfolio reducers in one pass. `asOfSeq` is the last event seq, never wall-clock. `portfolio` must carry per-account origin and a display currency; do not perform FX conversion.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/snapshot.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/snapshot.ts packages/session/dsh-invest-executor-session-projection/src/approvals.ts packages/session/dsh-invest-executor-session-projection/tests/snapshot.spec.ts
git commit -m "feat(executor): aggregate executor session snapshot"
```
