# Core Executor Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `dsh-invest-executor`: the Executor contract, action sets, provider registry, ComposeExecutor, aggregate actions/inbox, target validation, and receipt routing.

**Architecture:** An ordinary Executor is a provider-owned per-account driver with its own actions and account. ComposeExecutor is the session-level main-agent driver: it owns `ownActions()`, aggregates `executor.actions()`, owns the unique inbox, routes executor-level actions, and appends events through a narrow sink. Providers implement only the contract; Compose never imports a provider package.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor-session-format` types, no provider runtime dependency.

**Spec:** `docs/invest/index.html` §03.5/§07/§11.1/§13.5.

## Global Constraints

- `ExecutorSession` ↔ `ComposeExecutor` is 1:1; this package creates the driver, not the log.
- `compose.actions() = ownActions() + all executor.actions()`, preserving owner/target/variant.
- Each Executor has exactly one paper/live `ExecutorAccount`; composition is fixed at session creation.
- Bridge is the only external adapter and calls only `compose.actions()/submit()/inbox()`.
- Executor actions are not exposed directly to Bridge/agent/UI.
- Missing or foreign target rejects before any event append; compose-level actions are not routed to an executor.
- Provider packages may depend on the `./contract` export only; they must not import the Compose runtime.
- No LLM, no strategy decision, no direct venue protocol in this package.

## Review Focus

- A missing target, an unknown executor, or an account mismatch must reject before inbox insertion.
- The same logical action (`order.place`) on perp and spot must remain two variants, not be flattened.
- Compose own actions must never be sent to an executor.
- A provider returning an action with a different owner/target shape must fail closed.
- A receipt for an unknown action must be rejected, not silently dropped.

---

### Task 1: Executor contract and package export

**Files:**
- Create: `packages/core/dsh-invest-executor/src/contract.ts`
- Create: `packages/core/dsh-invest-executor/src/index.ts`
- Test: `packages/core/dsh-invest-executor/tests/contract.spec.ts`

**Interfaces:**
- Produces:
  - `type ExecutorMode = 'paper' | 'live'`
  - `interface ExecutorAccount { accountId: string; mode: ExecutorMode; venue: string; accountRef: string }`
  - `type ActionOwner = 'compose' | 'executor'`
  - `type ActionTarget = { kind: 'compose' } | { kind: 'executor'; executorId: string; accountId: string }`
  - `interface ActionDescriptor { name: string; owner: ActionOwner; inputSchema: Record<string, unknown>; riskClass: 'display' | 'write' | 'danger' }`
  - `interface ActionCall { actionId: string; name: string; actor: 'human'|'agent'|'loop'|'automation'; admission: 'immediate'|'next-step'|'next-turn'|'inject'; target: ActionTarget; args: unknown }`
  - `interface ActionListing extends ActionDescriptor { actionId: string; target: ActionTarget; executorId?: string; accountId?: string }`
  - `interface ExecutorReceipt { requestId: string; status: 'accepted'|'filled'|'rejected'|'unknown'; data?: unknown }`
  - `interface Executor { readonly executorId: string; readonly pluginId: string; readonly kind: string; readonly account: ExecutorAccount; actions(): readonly ActionDescriptor[]; submit(call: ActionCall): Promise<ExecutorReceipt>; close(): Promise<void> }`
  - `interface ExecutorFactory { readonly kind: string; create(config: { mode: ExecutorMode; account: ExecutorAccount }): Executor }`
  - `executorActionKey(listing: Pick<ActionListing, 'owner'|'name'|'target'>): string`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { executorActionKey } from '../src/contract.ts';

it('keys a variant by owner, name, and target', () => {
  expect(executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' } }))
    .toBe('executor:order.place:e1:a1');
  expect(executorActionKey({ owner: 'compose', name: 'compose.pause', target: { kind: 'compose' } }))
    .toBe('compose:compose.pause:');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the contract**

Export `executorActionKey(listing: Pick<ActionListing,'owner'|'name'|'target'>): string` and the types. Set `tsconfig`/`package.json` exports to include `./contract` with `types`/`import`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor
git commit -m "feat(executor): define executor contract"
```

---

### Task 2: Action sets and aggregate validation

**Files:**
- Create: `packages/core/dsh-invest-executor/src/action-set.ts`
- Test: `packages/core/dsh-invest-executor/tests/action-set.spec.ts`

**Interfaces:**
- Produces:
  - `class ActionSetError extends Error { code: 'duplicate'|'foreign-target'|'missing-target'|'bad-owner' }`
  - `mergeActionSets(own: readonly ActionDescriptor[], executors: readonly { executorId: string; account: ExecutorAccount; actions(): readonly ActionDescriptor[] }[]): readonly ActionListing[]`
  - Every executor descriptor becomes `owner: 'executor'`, `target: { kind:'executor', executorId, accountId }`; own descriptors must be `owner: 'compose'` and target compose.
  - Duplicate `executorActionKey` throws `duplicate`.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps perp and spot variants and dedupes exact keys', () => {
  const merged = mergeActionSets([], [
    { executorId: 'e1', account: account('a1'), actions: () => [desc('order.place')] },
    { executorId: 'e2', account: account('a2'), actions: () => [desc('order.place')] },
  ]);
  expect(merged).toHaveLength(2);
  expect(merged.map((a) => a.target)).toEqual([
    { kind: 'executor', executorId: 'e1', accountId: 'a1' },
    { kind: 'executor', executorId: 'e2', accountId: 'a2' },
  ]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/action-set.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `mergeActionSets`**

Copy descriptors; override owner/target for executor actions; reject an executor descriptor with `owner:'compose'` (`bad-owner`); dedupe by `executorActionKey`; preserve input order (own first, then executors in header order).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/action-set.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/action-set.ts packages/core/dsh-invest-executor/tests/action-set.spec.ts
git commit -m "feat(executor): aggregate action sets without flattening"
```

---

### Task 3: ComposeExecutor, inbox, and target routing

**Files:**
- Create: `packages/core/dsh-invest-executor/src/compose.ts`
- Test: `packages/core/dsh-invest-executor/tests/compose.spec.ts`

**Interfaces:**
- Produces:
  - `interface OwnAction { descriptor: ActionDescriptor; execute(call: ActionCall): Promise<unknown> }`
  - `interface ComposeExecutorOptions { ownActions: readonly OwnAction[]; executors: readonly Executor[]; append: (event: ExecutorEvent) => Promise<void>; now?: () => number }`
  - `class ComposeExecutor { ownActions(): readonly ActionDescriptor[]; actions(): readonly ActionListing[]; executors(): readonly { executorId; pluginId; kind; mode; accountId }[]; inbox(): readonly InboxItem[]; submit(call: ActionCall): Promise<{ actionId: string; status: 'queued' }>; runOwn(call: ActionCall): Promise<{ status: 'accepted'|'rejected'; data?: unknown }>; claim(admission: 'immediate'|'next-step'|'next-turn'): readonly InboxItem[]; close(): Promise<void> }`
  - `InboxItem = { actionId; name; target; actor; admission; status: 'pending' }`
  - `createComposeExecutor(options): ComposeExecutor`.

- [ ] **Step 1: Write the failing test**

```ts
it('routes executor targets and keeps compose actions internal', async () => {
  const c = createComposeExecutor({ ownActions: [own('compose.pause')], executors: [fakeExecutor('e1','a1')], append });
  await expect(c.submit(call('order.place', { kind: 'executor', executorId: 'e1', accountId: 'a1' }))).resolves.toMatchObject({ status: 'queued' });
  await expect(c.submit(call('order.place', { kind: 'executor', executorId: 'missing', accountId: 'a1' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await c.submit(call('compose.pause', { kind: 'compose' }));
  await expect(c.runOwn(call('compose.pause', { kind: 'compose' }))).resolves.toMatchObject({ status: 'accepted' });
  expect(c.inbox().map((i) => i.target.kind)).toEqual(['executor', 'compose']);
  expect(fakeExecutor('e1','a1').submitCalls).toHaveLength(0); // submit only queues; loop claims
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement ComposeExecutor**

Validate target before insertion; for executor targets require an existing executor and matching account; for compose targets require an own action with matching name. Queue in submission order; `claim` removes matching admission items and returns them; `submit` does not call `executor.submit` (the loop owns dispatch). Append `action/call` only after validation; append `action/rejected` for rejected foreign targets if the caller supplied an action id.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/tests/compose.spec.ts
git commit -m "feat(executor): compose aggregate actions and inbox"
```

---

### Task 4: Provider registry and lifecycle

**Files:**
- Create: `packages/core/dsh-invest-executor/src/registry.ts`
- Test: `packages/core/dsh-invest-executor/tests/registry.spec.ts`

**Interfaces:**
- Produces:
  - `interface ExecutorProviderRegistration { pluginId: string; kind: string; factory: ExecutorFactory }`
  - `class ExecutorRegistry { register(reg: ExecutorProviderRegistration): () => void; create(executorId: string, pluginId: string, kind: string, mode: ExecutorMode, account: ExecutorAccount): Executor; list(): readonly string[]; close(): Promise<void> }`
  - Duplicate `(pluginId, kind)` throws `duplicate`; a missing provider throws `unknown-provider`; `close` closes all instantiated executors once.

- [ ] **Step 1: Write the failing test**

```ts
it('registers one provider with two kinds and disposes idempotently', async () => {
  const r = new ExecutorRegistry();
  const dispose = r.register({ pluginId: 'binance', kind: 'perp', factory: fakeFactory() });
  expect(r.create('e1', 'binance', 'perp', 'paper', account('a1')).executorId).toBe('e1');
  expect(() => r.create('e2', 'binance', 'spot', 'paper', account('a2'))).toThrow('unknown-provider');
  dispose(); await r.close();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/registry.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the registry**

Store by `${pluginId}/${kind}`; `create` calls the factory and tracks the instance for `close`. The disposer removes only the exact registration; after dispose, `create` throws `unknown-provider`. Do not import provider packages.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/registry.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/registry.ts packages/core/dsh-invest-executor/tests/registry.spec.ts
git commit -m "feat(executor): add provider registry"
```
