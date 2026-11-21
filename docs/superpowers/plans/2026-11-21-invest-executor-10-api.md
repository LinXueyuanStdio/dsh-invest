# Executor API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose a transport-neutral executor-session API: a view snapshot, action submission, and incremental view events for the client.

**Architecture:** `ExecutorSessionApi` composes a `Bridge` and a session snapshot source. It returns `ExecutorSessionView` (UI-facing, no raw log) and `ExecutorViewEvent` deltas. It never exposes `ExecutorEvent` directly, never triggers a full replay on every action, and never talks to a provider.

**Tech Stack:** TypeScript 7, Vitest 3, bridge/core types, session projection.

**Spec:** `docs/invest/index.html` §05.7/§07/§08.3.

## Global Constraints

- Client receives view models + deltas, not raw `session.v1.jsonl` events.
- `ExecutorSessionView` includes `asOfSeq`, executor metadata, actions, inbox, portfolio/positions/orders, approvals, reconcile, session status.
- Every action submission goes through the Bridge; no direct executor path.
- Approval pending is `pendingInteraction`; result is in `action/result.approval`.
- No screenshot or DOM concern in this package.
- No FX conversion; per-account currency is preserved.

## Review Focus

- A view snapshot must include the executor/account/mode variant for every action.
- A submitted action must not disappear from the inbox until the loop claims it.
- An SSE delta must be ordered by `asOfSeq`; a late/duplicate seq must not regress the view.
- A missing session must return a typed `not-found`, not an empty snapshot.
- Cross-account portfolio must not hide the per-account source.

---

### Task 1: View model and snapshot

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/view.ts`
- Create: `packages/api/dsh-invest-executor-api/src/index.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/view.spec.ts`

**Interfaces:**
- Produces:
  - `interface ExecutorSessionView { executorSessionId: string; asOfSeq: number; status: string; title: string; accounts: readonly AccountView[]; executors: readonly ExecutorView[]; actions: readonly ActionView[]; inbox: readonly InboxView[]; orders: readonly OrderView[]; positions: readonly PositionView[]; portfolio: PortfolioView; approvals: readonly ApprovalView[]; reconcile: readonly ReconcileView[] }`
  - `interface AccountView { accountId: string; label: string; mode: 'paper'|'live'; venue: string; equity: string; currency: string }`
  - `interface ExecutorView { executorId: string; pluginId: string; kind: string; mode: 'paper'|'live'; accountId: string; venue: string; health: 'ok'|'degraded' }`
  - `interface ActionView extends ActionListing { available: boolean; kind: string; mode: 'paper'|'live' }`
  - `interface ApprovalView { actionId: string; target: ActionTarget; order: string; notional: string; reason: string; remainingMs: number; policy: string; outcome?: 'approved'|'rejected'|'timeout' }`
  - `interface ReconcileView { status: 'started'|'drift'|'assigned'|'resolved'|'failed'; executorId: string; accountId: string; diff: readonly { field: string; local: string; external: string }[]; source?: 'session'|'external'|'reconciled'; resolvedBy?: string }`
  - `interface InboxView { actionId: string; name: string; target: ActionTarget; status: string; actor: string; admission: string }`
  - `interface OrderView { clientOrderId: string; executorId: string; accountId: string; mode: 'paper'|'live'; status: string; qty: string; price: string }`
  - `interface PositionView { executorId: string; accountId: string; instrument: string; mode: 'paper'|'live'; qty: string; avg: string }`
  - `interface PortfolioView { asOfSeq: number; currency: string; equity: string; unrealizedPnl: string; exposure: string; openOrders: number; pendingApprovals: number }`
  - `createExecutorSessionView(input): ExecutorSessionView` — pure; throws `not-found` if session missing.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps executor/account/mode on every action', () => {
  const view = createExecutorSessionView({ session: sessionFixture(), actions: [listing('order.place', 'e1', 'a1', 'paper')] });
  expect(view.actions[0]).toMatchObject({ executorId: 'e1', accountId: 'a1', mode: 'paper' });
  expect(view.asOfSeq).toBe(3);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/view.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the view builder**

Define the view types and a pure `createExecutorSessionView`. Preserve per-account groups; `portfolio` is display-only. No raw event arrays in the view.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/view.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api
git commit -m "feat(executor): expose executor session view model"
```

---

### Task 2: Snapshot + submit API

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/api.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/api.spec.ts`

**Interfaces:**
- Produces:
  - Re-export type `ActionCall`, `ActionTarget`, `ActionListing` from `dsh-invest-executor` for client packages; do not re-export ComposeExecutor.
  - `interface ExecutorSessionApi { snapshot(executorSessionId: string): Promise<ExecutorSessionView>; submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>; eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent> }`
  - `createExecutorSessionApi({ bridge, sessions }): ExecutorSessionApi`
  - `ExecutorViewEvent` = `{ seq; type: 'view/patch'|'view/replace'; patch?: Partial<ExecutorSessionView> }`.

- [ ] **Step 1: Write the failing test**

```ts
it('submits through the bridge and returns a new snapshot', async () => {
  const api = createExecutorSessionApi({ bridge, sessions });
  const result = await api.submit('es_1', call);
  expect(result.ok).toBe(true);
  expect(bridge.submits).toHaveLength(1);
  const view = await api.snapshot('es_1');
  expect(view.inbox).toContainEqual(expect.objectContaining({ actionId: call.actionId }));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/api.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement snapshot/submit**

`snapshot` reads the projection, actions via bridge, and session metadata; `submit` delegates to bridge and does not fabricate an inbox item (the projection will reflect it after the action event). `eventStream` reads session events from `fromSeq` and emits monotonic view deltas; duplicate/late seq is skipped.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/api.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/api.ts packages/api/dsh-invest-executor-api/tests/api.spec.ts
git commit -m "feat(executor): add snapshot and submit API"
```

---

### Task 3: Host route adapter

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/routes.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/routes.spec.ts`

**Interfaces:**
- Produces:
  - `interface ExecutorRouteRegistrar { get(path: string, handler: (req: { params: Record<string,string> }) => Promise<unknown>): () => void; post(path: string, handler: (req: { params; body: unknown }) => Promise<unknown>): () => void }`
  - `registerExecutorSessionRoutes(registrar: ExecutorRouteRegistrar, api: ExecutorSessionApi): () => void`
  - Routes: `GET /dsh-invest/executor-sessions/:id`, `POST /dsh-invest/executor-sessions/:id/actions`, `GET /dsh-invest/executor-sessions/:id/stream`.
- The route layer only adapts HTTP; it does not add a second action path or read the raw log.

- [ ] **Step 1: Write the failing test**

```ts
it('registers snapshot, submit, and stream routes and rejects unknown body targets', async () => {
  const registrar = fakeRegistrar();
  registerExecutorSessionRoutes(registrar, fakeApi());
  expect(registrar.paths).toEqual(expect.arrayContaining([
    'GET /dsh-invest/executor-sessions/:id',
    'POST /dsh-invest/executor-sessions/:id/actions',
    'GET /dsh-invest/executor-sessions/:id/stream',
  ]));
  const response = await registrar.call('POST /dsh-invest/executor-sessions/:id/actions', { body: { name: 'order.place' } });
  expect(response).toMatchObject({ ok: false, code: 'missing-target' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the route adapter**

Map request params/body to `api.snapshot/submit/eventStream`; call `registrar.get/post`; do not import a concrete web server or DSH host. Return serializable errors with stable codes. The stream handler yields SSE frames `data: <json>\n\n`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/routes.ts packages/api/dsh-invest-executor-api/tests/routes.spec.ts
git commit -m "feat(executor): add host route adapter"
```
