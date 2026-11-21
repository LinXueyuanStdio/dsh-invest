# Core Executor Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `dsh-invest-executor`: the Executor contract **with a per-executor inbox**, action sets, provider registry, ComposeExecutor with a compose-level inbox, one aggregate inbox read, the executor pump, target validation, result recording, and restart rebuild from the projection.

**Architecture:** An ordinary Executor is a provider-owned per-account driver. **It owns its own inbox** and executes one claimed item per `pumpOne(authorize)`. ComposeExecutor is the session-level driver: it owns `ownActions()`, aggregates `executor.actions()` into one variant-preserving catalog, **also owns a compose-level inbox**, aggregates every inbox into one read-only `inbox()` for Bridge/UI, claims only its own actions, routes `submit` into the addressed owner's inbox, records results, and appends every event through one narrow sink. The clock turn in `dsh-invest-executor-loop` calls `executor.pumpOne(authorize)`; the Executor has no timer, no loop, and no way around `authorize`. Providers implement only the contract; Compose never imports a provider package.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor-session-format` (event types and `ActionTarget`), `dsh-invest-executor-session-projection` (`InboxItem` base type only), Node `^22.19.0 || >=24.0.0`, no provider runtime dependency.

**Spec:** `docs/invest/index.html` §03.5/§07/§11.1/§13.5.

**Spec delta:** the spec has been updated for the 2026-11-21 grilling: every Executor holds its own inbox; Compose also holds a compose-level inbox; `compose.inbox()` is the aggregate read; `executor.pumpOne(authorize)` drives one item per step. This plan implements that corrected shape.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- Each Executor holds exactly one inbox; ComposeExecutor holds its own compose-level inbox. There is no third inbox and no sidecar file.
- `compose.inbox()` is the only aggregate read. It merges the compose inbox and every executor inbox by owner, then header order, then `seq`. Bridge/UI/API read this one list; nobody reads an executor inbox behind Compose's back.
- `Executor.submit(call)` only queues into its own inbox and returns `status:'queued'`. It never executes. `Executor.pumpOne(authorize?)` is the only execution path: it claims one admissible item, calls `authorize`, and executes only on `allow`.
- The Executor is **not** an independent clock or loop. One session clock remains the only turn trigger; the loop (plan 08) drives `pumpOne` inside a Compose clock turn and writes one step per pumped item.
- Risk/approval stay above the Executor: `pumpOne(authorize)` claims first and then calls the injected `authorize` (owned by the Compose/loop seam in plan 08, never by the provider). `deny` rejects, `ask` leaves the item claimed with a `pendingInteraction` receipt and does **not** execute. An Executor cannot skip `authorize` when one is supplied.
- `compose.actions() = ownActions() + all executor.actions()`, preserving owner/target/variant. The same `order.place` on two executors is two variants and must never be flattened.
- Each Executor has exactly one paper/live `ExecutorAccount`; composition is fixed at construction.
- Compose claims **only its own** actions (`compose.claim()` never returns an executor-owned item). Executor-owned items are claimed by their Executor (`pumpOne` or an explicit turn-start `claim('next-turn')`).
- Restart rebuilds every inbox from the projection's pending `action/call` rows **by target**; nothing is persisted for an inbox and no sidecar exists. A `settled` projection row is not restored.
- The Bridge is the only external adapter and calls only `compose.actions()`, `compose.submit()`, `compose.inbox()`.
- Executor actions are not exposed directly to Bridge/agent/UI; only `compose.actions()` is.
- A missing/foreign target, unknown action, bad admission, or duplicate actionId rejects before any event append.
- Compose-level actions are never routed to an executor; executor-level actions never bypass Compose.
- ComposeExecutor is the single writer: the loop appends turn/step/risk events through `compose.append()`; the executor's `venue/*` events go through the same serialized session writer, never a second sink.
- Provider packages may depend on the `./contract` export only; they must not import the Compose runtime.
- No LLM, no strategy decision, no direct venue protocol in this package.
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- `Executor.submit` must leave the call in the executor's inbox and must not touch the venue; only `pumpOne` may execute.
- A `pumpOne` that is handed an `authorize` returning `deny` or `ask` must never call the venue, and `ask` must leave the item claimed and visible.
- A pending `next-turn` item must never be pumped; only a turn-start `claim('next-turn')` makes it admissible.
- `compose.inbox()` must show compose-owned and executor-owned items in one list with `owner` and `target` intact; a later executor settlement must not leave a ghost row in the aggregate.
- A missing target, an unknown executor, or an account mismatch must reject before inbox insertion and before `action/call`.
- Perp and spot `order.place` must remain two variants with distinct `actionId`/target; a compose action must never be handed to an executor.
- A provider descriptor that claims `owner:'compose'` must fail session creation, not be silently rewritten.
- A receipt for an unknown actionId must reject, not be dropped; a second result for a settled action must not append a second `action/result`.
- Restart restore must filter by target and renumber `seq` per owner; a settled projection row must not come back.
- `close()` must close every executor exactly once and make later submit/claim/pump/append fail with `closed`.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/contract.ts` | Executor/inbox/action/account/receipt/authorize types, `ActionTarget` re-export, `executorActionKey`, `ComposeError`, event-sink type | `ActionTarget`, `ExecutorEvent` from session-format; `InboxItem` base from session-projection | `ExecutorMode`, `ActionActor`, `Admission`, `ClaimableAdmission`, `ActionOwner`, `RiskClass`, `ExecutorAccount`, `ActionDescriptor`, `ActionCall`, `ActionListing`, `ApprovalStamp`, `ApprovalRequest`, `InboxItem`, `AuthorizeDecision`, `PumpAuthorize`, `ExecutorReceipt`, `Executor`, `ExecutorFactory`, `ExecutorSummary`, `PendingExecutorEvent`, `ComposeError`, `executorActionKey` |
| `src/action-set.ts` | Merge own + executor descriptors without flattening; validate owner/target | `contract.ts` | `ActionSetError`, `ExecutorActionSource`, `mergeActionSets`, `assertActionCallTarget` |
| `src/executor-inbox.ts` | The executor-owned inbox, its pump policy, the worker that implements `Executor` around one `execute`, and the projection rebuild injector | contract, projection `InboxItem` | `ExecutorInbox`, `createExecutorInbox`, `nextInboxItem`, `InboxOwner`, `ownerOf`, `restoreInboxItems`, `ExecutorWorkerOptions`, `createExecutorWorker` |
| `src/compose.ts` | ComposeExecutor construction, aggregate catalog, aggregate inbox, own-inbox claim, submit routing, `runOwn`, `recordResult`, `append`, `close` | contract, action-set, executor-inbox, projection `InboxItem` | `OwnAction`, `OwnActionResult`, `ComposeExecutor`, `ComposeExecutorOptions`, `createComposeExecutor`, `actionCallOf` |
| `src/registry.ts` | `(pluginId, kind)` provider registry, executor instance lifecycle, restore pass-through | contract | `ExecutorProviderRegistration`, `ExecutorRegistryError`, `ExecutorRegistry` |
| `src/index.ts` | Package surface; no logic | all above | re-exports the names above |
| `tests/helpers/fixtures.ts` | Account/call/descriptor/projected-item fixtures and the worker-backed fake executor | contract, executor-inbox, projection types | `account`, `desc`, `ownDesc`, `call`, `item`, `projected`, `FakeExecutor`, `fakeExecutor` |
| `package.json` / `tsconfig.tests.json` | Workspace deps (`session-format`, `session-projection`), `./contract` export, test-project inclusion (plan 00 owns the two tsconfigs) | — | — |

**Failure codes and effects**

| Code | Raised by | Appended before failure? |
|---|---|---|
| `missing-target` | `submit`, `assertActionCallTarget` | no |
| `foreign-target` | `submit` (unknown executor / account mismatch), `executor.submit` (target is not that executor), `runOwn` (non-compose target) | no |
| `unknown-action` | `submit` (name not in the target's catalog), `executor.submit`, `runOwn`, `recordResult`, `ExecutorInbox.settle` | no |
| `bad-admission` | `submit`, `executor.submit` | no |
| `duplicate` | `submit` (same actionId), `executor.submit` (same actionId), `mergeActionSets` (same variant key), registry duplicate | no |
| `bad-owner` | `mergeActionSets` / session construction | no session created |
| `invalid-composition` | `createComposeExecutor` (empty/duplicate executorId/accountId) | no session created |
| `closed` | `submit`, `claim`, `runOwn`, `recordResult`, `append`, `executor.submit`, `executor.claim`, `executor.pumpOne` after close | no |
| `unknown-provider` / `bad-factory` | `ExecutorRegistry.create` | no executor instance |

Every error message starts with its code (for example `bad-owner: executor "e1" returned a compose-owned action`) so `toThrow('bad-owner')` is a valid assertion and logs stay stable.

**Runtime state transitions**

| Object | From | Trigger | To |
|---|---|---|---|
| executor `InboxItem` | `pending` | `pumpOne` / `claim(admission)` | `claimed` (still returned by `inbox()`) |
| executor `InboxItem` | `claimed` | `pumpOne` returns `allow`/`deny` | `settled` (removed from `inbox()`) |
| executor `InboxItem` | `claimed` | `pumpOne` returns `ask` | unchanged `claimed` + `status:'pending'` receipt (no execution) |
| compose `InboxItem` | `pending` | `compose.claim(admission)` | `claimed` (still returned by `inbox()`) |
| compose `InboxItem` | `pending`/`claimed` | `recordResult` / `runOwn` success | `settled` + result |
| `ComposeExecutor` | open | `close()` | closed (idempotent, same promise); reads still work |
| `ExecutorRegistry` | open | `close()` | closed; later `create` throws `closed` |

---

**Cross-package imports:** `dsh-invest-executor` is imported by `dsh-invest-executor-loop` (`ComposeExecutor`, `InboxItem`, `PendingExecutorEvent`, `ExecutorReceipt`, `ApprovalStamp`, `actionCallOf`, `nextInboxItem`), `dsh-invest-executor-bridge` (`ComposeExecutor`, `ActionCall`, `ActionListing`, `InboxItem`), and the API/client packages (`ActionCall`, `ActionTarget`, `ActionListing`, `ExecutorMode`). Providers may import `dsh-invest-executor/contract` only. This package imports `ActionTarget`/`ExecutorEvent` from session-format and the `InboxItem` base type from session-projection.

### Task 1: Executor contract, inbox types, keying, and package export

**Files:**
- Create: `packages/core/dsh-invest-executor/src/contract.ts`
- Create: `packages/core/dsh-invest-executor/src/index.ts`
- Create: `packages/core/dsh-invest-executor/tests/contract.spec.ts`
- Modify: `packages/core/dsh-invest-executor/package.json` (add `dependencies` for `dsh-invest-executor-session-format` and `dsh-invest-executor-session-projection`; add `exports["./contract"]`)
- Modify: `packages/core/dsh-invest-executor/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ActionTarget`, `ExecutorEvent` from `dsh-invest-executor-session-format`; `InboxItem as ProjectedInboxItem` from `dsh-invest-executor-session-projection`.
- Produces (exact names later plans import):
  - `type ExecutorMode = 'paper' | 'live'`
  - `type ActionActor = 'human' | 'agent' | 'loop' | 'automation'`
  - `type Admission = 'immediate' | 'next-step' | 'next-turn' | 'inject'`
  - `type ClaimableAdmission = 'immediate' | 'next-step' | 'next-turn'`
  - `type ActionOwner = 'compose' | 'executor'`
  - `type RiskClass = 'display' | 'write' | 'danger'`
  - `interface ExecutorAccount { accountId: string; mode: ExecutorMode; venue: string; accountRef: string; currency?: string }`
  - `interface ActionDescriptor { name: string; owner: ActionOwner; inputSchema: Readonly<Record<string, unknown>>; riskClass: RiskClass; admission?: Admission; available?: boolean }`
  - `interface ActionCall { actionId: string; name: string; actor: ActionActor; admission: Admission; target: ActionTarget; args: unknown; rationale?: string }`
  - `interface ActionListing extends ActionDescriptor { actionId: string; target: ActionTarget; executorId?: string; accountId?: string; kind?: string; mode?: ExecutorMode }`
  - `interface ApprovalStamp { outcome: 'approved' | 'rejected' | 'timeout'; decidedBy: string; decidedAt: number; decisionSource: 'human' | 'agent' | 'timeout' | 'policy'; policy: string; deadline: number }`
  - `interface ApprovalRequest { policy: string; deadline: number; summary: string }`
  - `interface InboxItem extends ProjectedInboxItem { readonly owner: ActionOwner }`
  - `type AuthorizeDecision = { outcome:'allow'; approval?: ApprovalStamp } | { outcome:'deny'; reason:string; approval?: ApprovalStamp } | { outcome:'ask'; request: ApprovalRequest; approval?: ApprovalStamp }`
  - `type PumpAuthorize = (item: InboxItem) => Promise<AuthorizeDecision> | AuthorizeDecision`
  - `interface ExecutorReceipt { requestId: string; actionId?: string; status: 'queued' | 'pending' | 'accepted' | 'filled' | 'rejected' | 'unknown'; data?: unknown; approval?: ApprovalStamp; failure?: { code: string; retryable: boolean; message: string } }`
  - `interface Executor { readonly executorId: string; readonly pluginId: string; readonly kind: string; readonly account: ExecutorAccount; readonly health?: 'ok' | 'degraded'; actions(): readonly ActionDescriptor[]; inbox(): readonly InboxItem[]; claim(admission: ClaimableAdmission): readonly InboxItem[]; submit(call: ActionCall): Promise<ExecutorReceipt>; pumpOne(authorize?: PumpAuthorize): Promise<ExecutorReceipt | undefined>; close(): Promise<void> }`
  - `interface ExecutorFactory { readonly kind: string; create(config: { executorId: string; mode: ExecutorMode; account: ExecutorAccount; restore?: readonly ProjectedInboxItem[] }): Executor }`
  - `interface ExecutorSummary { executorId: string; pluginId: string; kind: string; mode: ExecutorMode; accountId: string; venue: string; health: 'ok' | 'degraded' }`
  - `type PendingExecutorEvent = Omit<ExecutorEvent, 'seq' | 'time'>`
  - `class ComposeError extends Error { readonly code: 'missing-target' | 'foreign-target' | 'unknown-action' | 'bad-admission' | 'duplicate' | 'bad-owner' | 'invalid-composition' | 'closed' }`
  - `executorActionKey(listing: Pick<ActionListing, 'owner' | 'name' | 'target'>): string`
- `ActionListing.actionId` is the stable **variant** id `executorActionKey(...)`; action/call instance ids remain caller-supplied and unique in the inboxes. This is what keeps two `order.place` variants distinct.
- `InboxItem` extends the projection type instead of copying it: the cold fold still owns `actionId/name/target/actor/admission/args/rationale/status/result/seq/time`, and the core adds the runtime-only `owner`. When plan 05 later adds `owner` itself, this interface collapses to a re-export with no call-site change.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { ComposeError, executorActionKey } from '../src/contract.ts';
import type { ExecutorReceipt, InboxItem } from '../src/contract.ts';

it('keys a variant by owner, name, and target', () => {
  expect(executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } }))
    .toBe('executor:order.place:e1:a1');
  expect(executorActionKey({ owner: 'compose', name: 'compose.pause', target: { kind: 'compose' } }))
    .toBe('compose:compose.pause:');
});

it('keeps two executor variants distinct', () => {
  const perp = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } });
  const spot = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' } });
  expect(perp).not.toBe(spot);
});

it('carries a stable compose error code', () => {
  expect(new ComposeError('foreign-target', 'x')).toMatchObject({ code: 'foreign-target', name: 'ComposeError' });
});

it('admits queued and pending receipts while keeping the inbox owner explicit', () => {
  const queued: ExecutorReceipt = { requestId: 'r1', actionId: 'a', status: 'queued' };
  const pending: ExecutorReceipt = { requestId: 'r2', actionId: 'a', status: 'pending' };
  const owner: Pick<InboxItem, 'owner'> = { owner: 'executor' };
  expect([queued.status, pending.status, owner.owner]).toEqual(['queued', 'pending', 'executor']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: FAIL — `../src/contract.ts` cannot be resolved.

- [ ] **Step 3: Implement the contract and exports**

`import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format'`, `import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection'`, and `export type { ActionTarget }`. `InboxItem` is `export interface InboxItem extends ProjectedInboxItem { readonly owner: ActionOwner }`. `ComposeError` sets `this.name = 'ComposeError'` and starts its message with the code. Implement `executorActionKey` as `${owner}:${name}:${target.kind === 'executor' ? \`${target.executorId}:${target.accountId}\` : ''}`. Add the two workspace dependencies, the `./contract` export (`{ "types": "./src/contract.ts", "import": "./src/contract.ts" }`), and the test include; run `pnpm install` from the repo root. `src/index.ts` re-exports `./contract.ts` for now.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor run typecheck`
Expected: PASS.

```bash
git add packages/core/dsh-invest-executor
git commit -m "feat(executor): define the executor and inbox contract"
```

---

### Task 2: Action sets without flattening and target validation

**Files:**
- Create: `packages/core/dsh-invest-executor/src/action-set.ts`
- Create: `packages/core/dsh-invest-executor/tests/action-set.spec.ts`
- Create: `packages/core/dsh-invest-executor/tests/helpers/fixtures.ts`
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `action-set.ts`)

**Interfaces:**
- Consumes: `ActionDescriptor`, `ActionListing`, `ActionCall`, `ExecutorAccount`, `executorActionKey`.
- Produces:
  - `class ActionSetError extends Error { readonly code: 'duplicate' | 'bad-owner' | 'missing-target' | 'foreign-target' }`
  - `interface ExecutorActionSource { executorId: string; pluginId: string; kind: string; account: ExecutorAccount; actions(): readonly ActionDescriptor[] }`
  - `mergeActionSets(own: readonly ActionDescriptor[], executors: readonly ExecutorActionSource[]): readonly ActionListing[]`
  - `assertActionCallTarget(call: Pick<ActionCall, 'target'>): void`
- `mergeActionSets` order is own descriptors first, then executors in input order, preserving each `actions()` order. Own descriptors must have `owner:'compose'`; executor descriptors are forced to `owner:'executor'` and `target:{kind:'executor', executorId, accountId}`. A descriptor with `owner:'compose'` inside an executor source throws `bad-owner`. Duplicate `executorActionKey` throws `duplicate`. `available` defaults to `true`.
- `assertActionCallTarget` throws `missing-target` when `target` is absent, incomplete (`kind:'executor'` without non-empty `executorId`/`accountId`), or an unknown kind; it never fills a target.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { assertActionCallTarget, mergeActionSets } from '../src/action-set.ts';
import { account, call, desc, ownDesc } from './helpers/fixtures.ts';

function source(executorId: string, pluginId: string, kind: string, accountId: string, names: readonly string[]) {
  return { executorId, pluginId, kind, account: account(accountId), actions: () => names.map((name) => desc(name)) };
}

it('keeps perp and spot variants and dedupes exact keys', () => {
  const merged = mergeActionSets([], [
    source('e1', 'binance', 'perp', 'a1', ['order.place']),
    source('e2', 'binance', 'spot', 'a2', ['order.place']),
  ]);
  expect(merged).toHaveLength(2);
  expect(merged.map((item) => item.target)).toEqual([
    { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
    { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' },
  ]);
  expect(merged.map((item) => item.actionId)).toEqual(['executor:order.place:e1:a1', 'executor:order.place:e2:a2']);
  expect(merged.map((item) => item.kind)).toEqual(['perp', 'spot']);
});

it('puts compose own actions first with a compose target', () => {
  const merged = mergeActionSets([ownDesc('compose.pause')], [source('e1', 'binance', 'perp', 'a1', ['order.place'])]);
  expect(merged[0]).toMatchObject({ name: 'compose.pause', owner: 'compose', target: { kind: 'compose' }, actionId: 'compose:compose.pause:', available: true });
  expect(merged).toHaveLength(2);
});

it('fails closed on an executor descriptor that claims to be compose-owned', () => {
  expect(() => mergeActionSets([], [{ ...source('e1', 'binance', 'perp', 'a1', []), actions: () => [{ ...desc('x'), owner: 'compose' }] }]))
    .toThrow('bad-owner');
  expect(() => mergeActionSets([desc('x')], [])).toThrow('bad-owner');
});

it('rejects a duplicate variant key', () => {
  const duplicate = source('e1', 'binance', 'perp', 'a1', ['order.place']);
  expect(() => mergeActionSets([], [duplicate, duplicate])).toThrow('duplicate');
});

it('rejects a call without a complete target but never fills one', () => {
  expect(() => assertActionCallTarget({ target: undefined as never })).toThrow('missing-target');
  expect(() => assertActionCallTarget({ target: { kind: 'executor', executorId: '', accountId: 'a1' } })).toThrow('missing-target');
  expect(() => assertActionCallTarget({ target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: '' } })).toThrow('missing-target');
  expect(() => assertActionCallTarget({ target: { kind: 'host' } as never })).toThrow('foreign-target');
  expect(() => assertActionCallTarget(call('order.place', { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }))).not.toThrow();
  expect(() => assertActionCallTarget(call('compose.pause', { kind: 'compose' }))).not.toThrow();
});
```

`tests/helpers/fixtures.ts` is created in this step. `fakeExecutor` is a minimal `ExecutorActionSource`-compatible stub here; Task 3 replaces it with the worker-backed fixture that also implements `inbox`/`claim`/`pumpOne`:

```ts
import type { ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt } from '../../src/contract.ts';

export function account(accountId: string, mode: 'paper' | 'live' = 'paper'): ExecutorAccount {
  return { accountId, mode, venue: mode === 'paper' ? 'binance' : 'longbridge', accountRef: `vault:${accountId}`, currency: mode === 'paper' ? 'USDT' : 'HKD' };
}

export function desc(name: string, overrides: Partial<ActionDescriptor> = {}): ActionDescriptor {
  return { name, owner: 'executor', inputSchema: {}, riskClass: 'write', ...overrides };
}

export function ownDesc(name: string): ActionDescriptor {
  return { name, owner: 'compose', inputSchema: {}, riskClass: 'write' };
}

export function call(name: string, target: ActionCall['target'], overrides: Partial<ActionCall> = {}): ActionCall {
  return { actionId: 'a1', name, actor: 'human', admission: 'next-step', target, args: {}, ...overrides };
}

export function fakeExecutor(
  executorId: string,
  accountValue: ExecutorAccount,
  options: { pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[] } = {},
): Executor & { readonly calls: readonly ActionCall[]; readonly closed: number } {
  const calls: ActionCall[] = [];
  let closed = 0;
  const stub = {
    executorId,
    pluginId: options.pluginId ?? 'binance',
    kind: options.kind ?? 'perp',
    account: accountValue,
    actions: () => options.actions ?? [desc('order.place'), desc('order.cancel')],
    inbox: () => [],
    claim: () => [],
    submit: async (actionCall: ActionCall): Promise<ExecutorReceipt> => ({ requestId: `q-${actionCall.actionId}`, actionId: actionCall.actionId, status: 'queued' }),
    pumpOne: async () => undefined,
    close: async () => { closed += 1; },
  };
  return { ...stub, get calls() { return calls; }, get closed() { return closed; } };
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/action-set.spec.ts`
Expected: FAIL — `mergeActionSets` is not exported.

- [ ] **Step 3: Implement `mergeActionSets` and `assertActionCallTarget`**

Copy descriptors (`{ ...descriptor }`) before overriding, never mutate inputs. Own descriptors must be `owner:'compose'`; anything else throws `ActionSetError('bad-owner', ...)`. Track keys in a `Set<string>` and throw `ActionSetError('duplicate', ...)` on the second occurrence. Own descriptors keep `owner:'compose'` and get `target:{kind:'compose'}`. `available = descriptor.available ?? true`. `assertActionCallTarget` checks real field presence (`target !== undefined`, non-empty strings), not truthiness.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/action-set.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/action-set.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/action-set.spec.ts packages/core/dsh-invest-executor/tests/helpers/fixtures.ts
git commit -m "feat(executor): aggregate action sets without flattening"
```

---

### Task 3: Executor-owned inbox, the pump, and restart rebuild

**Files:**
- Create: `packages/core/dsh-invest-executor/src/executor-inbox.ts`
- Create: `packages/core/dsh-invest-executor/tests/executor-inbox.spec.ts`
- Modify: `packages/core/dsh-invest-executor/tests/helpers/fixtures.ts` (worker-backed `fakeExecutor`, `item`, `projected`)
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `executor-inbox.ts`)

**Interfaces:**
- Consumes: `ActionCall`, `ExecutorReceipt`, `InboxItem`, `PumpAuthorize`, `AuthorizeDecision`, `PendingExecutorEvent`, `ComposeError`; `InboxItem as ProjectedInboxItem` from session-projection.
- Produces:
  - `interface ExecutorInbox { submit(call: ActionCall): ExecutorReceipt; inbox(): readonly InboxItem[]; claim(admission: ClaimableAdmission): readonly InboxItem[]; next(): InboxItem | undefined; settle(actionId: string, receipt: ExecutorReceipt): void; restore(items: readonly ProjectedInboxItem[]): void }`
  - `type InboxOwner = { kind: 'compose' } | { kind: 'executor'; executorId: string; accountId: string }`
  - `ownerOf(target: ActionTarget): ActionOwner`
  - `restoreInboxItems(items: readonly ProjectedInboxItem[], owner: InboxOwner): readonly InboxItem[]`
  - `nextInboxItem(items: readonly InboxItem[]): InboxItem | undefined`
  - `interface ExecutorWorkerOptions { executorId: string; pluginId: string; kind: string; account: ExecutorAccount; actions(): readonly ActionDescriptor[]; execute(call: ActionCall): Promise<ExecutorReceipt>; append?(event: PendingExecutorEvent): Promise<void>; now?(): number; restore?: readonly ProjectedInboxItem[] }`
  - `createExecutorInbox(options: { executorId: string; accountId: string; now?(): number }): ExecutorInbox`
  - `createExecutorWorker(options: ExecutorWorkerOptions): Executor`
- `submit` is queue-only: it validates the target (`foreign-target`), the action name (`unknown-action`), the admission (`bad-admission`), and the actionId (`duplicate`), creates `owner:'executor'`, `status:'pending'`, `seq: ++admissionSeq`, `time: now()`, and returns `{ requestId: \`queued:${actionId}\`, actionId, status:'queued' }`. Never calls `execute`.
- `claim(admission)` marks matching pending items `claimed`; `claim('next-step')` also drains `inject`; `claim('next-turn')` is the turn-start snapshot. Claimed items stay visible.
- `nextInboxItem` is the one pump policy shared by the worker and the loop: an already `claimed` item first (lowest `seq`), then the oldest pending `immediate`, then the oldest pending `next-step`/`inject`. A pending `next-turn` item is **never** admissible.
- `pumpOne(authorize?)`: `next()` → claim it if pending → call `authorize(item)` → `deny` settles a `rejected` receipt whose `data` is `{ code:'authorize-denied', reason }`; `ask` returns `{ status:'pending', data:{ code:'awaiting-approval', pendingInteraction: request } }` and leaves the item claimed; `allow` writes `venue/call` (when `append` is injected), calls `execute`, writes `venue/result`, and settles; a throw becomes `venue/error` plus a `rejected` receipt with `failure:{ code:'executor-error', retryable, message }` and `data:{ message }`, then settles. `authorize` is `allow` when omitted.
- The worker's venue correlation id is deterministic: `requestId = \`req-${executorId}-${actionId}\`` on `venue/call`, `venue/result`, and `venue/error`. `venue/result` carries `{ requestId, status, latencyMs }` with `latencyMs = now() - startedAt`; `venue/error` carries `{ requestId, code:'executor-error', retryable }` and never the error message.
- `append` is the serialized session writer the ComposeExecutor also uses; the worker never owns a sink and never writes turn/step events.
- `pumpOne` settles the item **before** it returns. If the loop's later `recordResult` append fails, the runtime item is already gone while the projection still shows the pending `action/call`; a restart re-queues it. Do not compensate with a second log, a sidecar, or a delayed settle — that would add a second writer.
- `restoreInboxItems` filters by target owner, drops `settled` rows, sorts by the projection `seq`, re-derives `owner`, and renumbers `seq: 1..n` per owner so the runtime admission counter cannot collide with log seq.
- `close()` is idempotent; after it, `submit`/`claim`/`pumpOne` throw `closed`, while `inbox()`/`actions()` stay readable.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import type { PendingExecutorEvent } from '../src/contract.ts';
import { nextInboxItem, ownerOf, restoreInboxItems } from '../src/executor-inbox.ts';
import { account, call, fakeExecutor, item, projected } from './helpers/fixtures.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' } as const;

it('keeps an executor-owned inbox and queues a submit without executing', async () => {
  const executor = fakeExecutor('e1', account('a1'));
  await expect(executor.submit(call('order.place', E1, { actionId: 'a' }))).resolves.toMatchObject({ actionId: 'a', status: 'queued' });
  expect(executor.inbox().map((entry) => [entry.actionId, entry.owner, entry.status])).toEqual([['a', 'executor', 'pending']]);
  expect(executor.calls).toEqual([]);
  expect(executor.claim('next-step').map((entry) => entry.status)).toEqual(['claimed']);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.inbox()[0]?.status).toBe('claimed');
});

it('pumps one claimed item through the worker and settles it', async () => {
  const executor = fakeExecutor('e1', account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  expect(await executor.pumpOne()).toMatchObject({ actionId: 'a', status: 'accepted' });
  expect(executor.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(executor.inbox()).toEqual([]);
  expect(await executor.pumpOne()).toBeUndefined();
});

it('rejects a foreign target, an undeclared action, a bad admission, and a duplicate id', async () => {
  const executor = fakeExecutor('e1', account('a1'));
  await expect(executor.submit(call('order.place', E2))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(executor.submit(call('order.unknown', E1))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(executor.submit(call('order.place', E1, { admission: 'later' as never }))).rejects.toMatchObject({ code: 'bad-admission' });
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  await expect(executor.submit(call('order.place', E1, { actionId: 'a' }))).rejects.toMatchObject({ code: 'duplicate' });
});

it('never pumps a pending next-turn item until a turn-start claim', async () => {
  const executor = fakeExecutor('e1', account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 't', admission: 'next-turn' }));
  expect(await executor.pumpOne()).toBeUndefined();
  expect(executor.calls).toEqual([]);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.claim('next-turn').map((entry) => entry.actionId)).toEqual(['t']);
  expect(await executor.pumpOne()).toMatchObject({ actionId: 't', status: 'accepted' });
});

it('stops before executing when authorize denies or asks', async () => {
  const executor = fakeExecutor('e1', account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  const denied = await executor.pumpOne(() => ({ outcome: 'deny', reason: 'limit' }));
  expect(denied).toMatchObject({ actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox()).toEqual([]);

  await executor.submit(call('order.place', E1, { actionId: 'b' }));
  const asked = await executor.pumpOne(() => ({ outcome: 'ask', request: { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' } }));
  expect(asked).toMatchObject({ actionId: 'b', status: 'pending', data: { code: 'awaiting-approval' } });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['b', 'claimed']]);
  expect(await executor.pumpOne(() => ({ outcome: 'allow' }))).toMatchObject({ actionId: 'b', status: 'accepted' });
});

it('writes venue events around an allowed call and keeps a fault in the receipt', async () => {
  const appended: PendingExecutorEvent[] = [];
  const ok = fakeExecutor('e1', account('a1'), { append: async (event) => { appended.push(event); } });
  await ok.submit(call('order.place', E1, { actionId: 'a' }));
  await ok.pumpOne(() => ({ outcome: 'allow' }));
  expect(appended.map((event) => event.type)).toEqual(['venue/call', 'venue/result']);
  expect(appended[0]?.data).toMatchObject({ requestId: 'req-e1-a', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', actionId: 'a' });
  expect(appended[1]?.data).toMatchObject({ requestId: 'req-e1-a', status: 'accepted', latencyMs: 0 });

  const failing = fakeExecutor('e1', account('a1'), { fail: Object.assign(new Error('venue down'), { retryable: true }) });
  await failing.submit(call('order.place', E1, { actionId: 'f' }));
  const receipt = await failing.pumpOne(() => ({ outcome: 'allow' }));
  expect(receipt).toMatchObject({ status: 'rejected', data: { message: 'venue down' }, failure: { code: 'executor-error', retryable: true, message: 'venue down' } });
  expect(await failing.pumpOne()).toBeUndefined();
});

it('rebuilds each inbox from projected pending items by target', () => {
  const projectedItems = [
    projected('a', E1, { seq: 2 }),
    projected('settled', E1, { seq: 3, status: 'settled', result: 'accepted' }),
    projected('b', E2, { seq: 1 }),
    projected('p', { kind: 'compose' }, { name: 'compose.pause', seq: 4 }),
  ];
  expect(ownerOf(E1)).toBe('executor');
  expect(ownerOf({ kind: 'compose' })).toBe('compose');
  expect(restoreInboxItems(projectedItems, E1).map((entry) => [entry.actionId, entry.owner, entry.seq])).toEqual([['a', 'executor', 1]]);
  expect(restoreInboxItems(projectedItems, { kind: 'compose' }).map((entry) => entry.actionId)).toEqual(['p']);
  expect(fakeExecutor('e1', account('a1'), { restore: projectedItems }).inbox().map((entry) => entry.actionId)).toEqual(['a']);
});

it('prefers claimed items, then immediate, then next-step and inject', () => {
  const step = item('s', E1, { admission: 'next-step', seq: 1 });
  const immediate = item('i', E1, { admission: 'immediate', seq: 2 });
  const claimed = item('c', E1, { admission: 'next-step', seq: 3, status: 'claimed' });
  const nextTurn = item('t', E1, { admission: 'next-turn', seq: 0 });
  const inject = item('j', E1, { admission: 'inject', seq: 4 });
  expect(nextInboxItem([step, immediate, claimed, nextTurn])?.actionId).toBe('c');
  expect(nextInboxItem([step, immediate, nextTurn])?.actionId).toBe('i');
  expect(nextInboxItem([step, inject, nextTurn])?.actionId).toBe('s');
  expect(nextInboxItem([inject, nextTurn])?.actionId).toBe('j');
  expect(nextInboxItem([nextTurn])).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/executor-inbox.spec.ts`
Expected: FAIL — `../src/executor-inbox.ts` cannot be resolved.

- [ ] **Step 3: Implement the inbox, the worker, and the rebuild injector**

`createExecutorInbox` keeps `items: InboxItem[]` and `settled: Set<string>`; `inbox()` returns frozen copies of the unsettled items in admission order. `next()` delegates to `nextInboxItem(inbox())` and claims the item when it is pending. `claim` filters by `status:'pending'` plus `admission === requested || (requested === 'next-step' && admission === 'inject')`, sorts by `seq`, marks `claimed`, and returns frozen copies. `settle` throws `ComposeError('unknown-action')` when the id is unknown.

`createExecutorWorker` wires the inbox to `actions`, `execute`, `append`, `now`, and `restore`; its `pumpOne` is the only place that calls `execute`. Use `ComposeError` for every rejection so the loop and the Bridge see the same codes. In `restoreInboxItems`, filter with `target.kind`/`executorId`/`accountId`, sort by `seq`, and renumber `1..n`; never mutate the input.

Update `tests/helpers/fixtures.ts` so `fakeExecutor` is worker-backed:

```ts
import type {
  ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt,
  InboxItem, PendingExecutorEvent,
} from '../../src/contract.ts';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import { createExecutorWorker } from '../../src/executor-inbox.ts';

export function item(actionId: string, target: ActionCall['target'], overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {},
    status: 'pending', seq: 1, time: 1, owner: target.kind === 'compose' ? 'compose' : 'executor', ...overrides,
  };
}

export function projected(actionId: string, target: ActionCall['target'], overrides: Partial<ProjectedInboxItem> = {}): ProjectedInboxItem {
  return { actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {}, status: 'pending', seq: 1, time: 1, ...overrides };
}

export interface FakeExecutor extends Executor {
  readonly calls: readonly ActionCall[];
  readonly closed: number;
  receipt?: ExecutorReceipt;
  fail?: Error;
}

export function fakeExecutor(executorId: string, accountValue: ExecutorAccount, options: {
  pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[];
  append?: (event: PendingExecutorEvent) => Promise<void>;
  receipt?: ExecutorReceipt; fail?: Error; restore?: readonly ProjectedInboxItem[]; now?: () => number;
} = {}): FakeExecutor {
  const calls: ActionCall[] = [];
  const state = { receipt: options.receipt, fail: options.fail, closed: 0 };
  const worker = createExecutorWorker({
    executorId,
    pluginId: options.pluginId ?? 'binance',
    kind: options.kind ?? 'perp',
    account: accountValue,
    actions: () => options.actions ?? [desc('order.place'), desc('order.cancel')],
    append: options.append,
    restore: options.restore,
    now: options.now ?? (() => 1_000),
    execute: async (actionCall) => {
      calls.push(actionCall);
      if (state.fail !== undefined) throw state.fail;
      return state.receipt ?? { requestId: `r-${calls.length}`, status: 'accepted' };
    },
  });
  return {
    ...worker,
    close: async () => { state.closed += 1; await worker.close(); },
    get calls() { return calls; },
    get closed() { return state.closed; },
    get receipt() { return state.receipt; },
    set receipt(value) { state.receipt = value; },
    get fail() { return state.fail; },
    set fail(value) { state.fail = value; },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/executor-inbox.spec.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/executor-inbox.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/executor-inbox.spec.ts packages/core/dsh-invest-executor/tests/helpers/fixtures.ts
git commit -m "feat(executor): give every executor its own inbox and pump"
```

---

### Task 4: ComposeExecutor construction, aggregate catalog, and aggregate inbox

**Files:**
- Create: `packages/core/dsh-invest-executor/src/compose.ts`
- Create: `packages/core/dsh-invest-executor/tests/compose-actions.spec.ts`
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `compose.ts`)

**Interfaces:**
- Consumes: `mergeActionSets`, `ActionSetError`, `Executor`, `ExecutorSummary`, `InboxItem`, `restoreInboxItems`, `ownerOf`.
- Produces:
  - `interface OwnAction { descriptor: ActionDescriptor; execute(call: ActionCall): Promise<{ status: 'accepted' | 'rejected'; data?: unknown }> | { status: 'accepted' | 'rejected'; data?: unknown } }`
  - `interface ComposeExecutorOptions { ownActions: readonly OwnAction[]; executors: readonly Executor[]; append: (event: PendingExecutorEvent) => Promise<void>; restore?: readonly ProjectedInboxItem[]; now?: () => number }`
  - `interface ComposeExecutor { ownActions(): readonly ActionDescriptor[]; actions(): readonly ActionListing[]; executors(): readonly ExecutorSummary[]; executorOf(target: ActionTarget): Executor | undefined; inbox(): readonly InboxItem[]; claim(admission: ClaimableAdmission): readonly InboxItem[]; submit(call: ActionCall): Promise<{ actionId: string; status: 'queued' }>; runOwn(call: ActionCall): Promise<OwnActionResult>; recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void>; append(event: PendingExecutorEvent): Promise<void>; close(): Promise<void> }`
  - `type OwnActionResult = { status: 'accepted' | 'rejected'; data?: unknown }`
  - `createComposeExecutor(options: ComposeExecutorOptions): ComposeExecutor`
  - `actionCallOf(item: InboxItem): ActionCall`
- Construction validates the composition before exposing it: at least one executor (`invalid-composition`), unique `executorId`, unique `accountId`, unique own-action name (`duplicate`), and the full merged catalog (`bad-owner`/`duplicate` from `mergeActionSets`). The catalog is computed once because composition is fixed; `actions()` returns a new frozen copy each call.
- `executors()` returns header-order summaries with `health = executor.health ?? 'ok'`.
- `executorOf(target)` returns the executor only for an executor target with a matching `accountId`; compose targets return `undefined`.
- `inbox()` merges the compose inbox first, then each executor inbox in header order, each in `seq` order, returning frozen copies. It never mutates and never claims.
- `restore` is the **whole** projected pending set (compose- and executor-target rows). It seeds `known`/`ids` for every row and seeds only compose-target rows into the compose inbox; executor-target rows are seeded by their own Executor (via the registry's `restore`), which is what keeps restart rebuild by target. Compose's own `seq` is renumbered from the restored rows.
- Items use `seq` as a per-owner **admission counter** (not log seq) and `time = now()`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createComposeExecutor, type OwnAction } from '../src/compose.ts';
import type { ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import { account, fakeExecutor, ownDesc, projected } from './helpers/fixtures.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' } as const;

const PAUSE: OwnAction = {
  descriptor: ownDesc('compose.pause'),
  execute: async () => ({ status: 'accepted', data: { paused: true } }),
};

function build(executors = [fakeExecutor('e1', account('a1'))], restore?: readonly ProjectedInboxItem[]) {
  const appended: unknown[] = [];
  return {
    compose: createComposeExecutor({ ownActions: [PAUSE], executors, append: async (event) => { appended.push(event); }, restore, now: () => 100 }),
    appended,
  };
}

it('exposes own actions plus every executor variant with owner and target', () => {
  const { compose } = build();
  expect(compose.ownActions().map((item) => item.name)).toEqual(['compose.pause']);
  expect(compose.actions().map((item) => item.actionId)).toEqual([
    'compose:compose.pause:',
    'executor:order.place:e1:a1',
    'executor:order.cancel:e1:a1',
  ]);
  expect(compose.actions().find((item) => item.name === 'order.place')).toMatchObject({
    owner: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1', kind: 'perp', mode: 'paper',
  });
});

it('summarizes executors in header order and resolves a target only with a matching account', () => {
  const e1 = fakeExecutor('e1', account('a1'));
  const e2 = fakeExecutor('e2', account('a2', 'live'), { pluginId: 'longbridge', kind: 'hk' });
  const { compose } = build([e1, e2]);
  expect(compose.executors()).toEqual([
    { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' },
    { executorId: 'paper:binance:spot', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', health: 'ok' },
  ]);
  expect(compose.executorOf(E1)).toBe(e1);
  expect(compose.executorOf({ kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a2' })).toBeUndefined();
  expect(compose.executorOf({ kind: 'compose' })).toBeUndefined();
});

it('returns frozen catalog copies', () => {
  const { compose } = build();
  const actions = compose.actions();
  expect(Object.isFrozen(actions)).toBe(true);
  expect(Object.isFrozen(actions[0]!)).toBe(true);
  expect(compose.actions()).not.toBe(actions);
});

it('fails session creation on an empty or duplicate composition', () => {
  expect(() => createComposeExecutor({ ownActions: [], executors: [], append: async () => {} })).toThrow('invalid-composition');
  expect(() => createComposeExecutor({
    ownActions: [], executors: [fakeExecutor('e1', account('a1')), fakeExecutor('e1', account('a2'))], append: async () => {},
  })).toThrow('invalid-composition');
  expect(() => createComposeExecutor({
    ownActions: [], executors: [fakeExecutor('e1', account('a1')), fakeExecutor('e2', account('a1'))], append: async () => {},
  })).toThrow('invalid-composition');
});

it('fails session creation on bad ownership or a duplicate own action', () => {
  const bad = fakeExecutor('e1', account('a1'), { actions: [{ ...ownDesc('order.place') }] });
  expect(() => createComposeExecutor({ ownActions: [], executors: [bad], append: async () => {} })).toThrow('bad-owner');
  expect(() => createComposeExecutor({ ownActions: [PAUSE, PAUSE], executors: [fakeExecutor('e1', account('a1'))], append: async () => {} }))
    .toThrow('duplicate');
});

it('aggregates the compose inbox and every executor inbox by owner and header order', () => {
  const restore = [
    projected('p', { kind: 'compose' }, { name: 'compose.pause', seq: 2 }),
    projected('x', E1, { seq: 1 }),
  ];
  const compose = createComposeExecutor({
    ownActions: [PAUSE],
    executors: [
      fakeExecutor('e1', account('a1'), { restore: [projected('a', E1)] }),
      fakeExecutor('e2', account('a2'), { restore: [projected('b', E2)] }),
    ],
    restore,
    append: async () => {},
    now: () => 100,
  });
  expect(compose.inbox().map((entry) => [entry.actionId, entry.owner, entry.target.kind])).toEqual([
    ['p', 'compose', 'compose'],
    ['a', 'executor', 'executor'],
    ['b', 'executor', 'executor'],
  ]);
  const snapshot = compose.inbox();
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!.target)).toBe(true);
  expect(compose.inbox()).not.toBe(snapshot);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-actions.spec.ts`
Expected: FAIL — `createComposeExecutor` is not exported.

- [ ] **Step 3: Implement construction, the catalog, and the aggregate read**

Validate duplicate `executorId`/`accountId` with `Set`s before calling `mergeActionSets`. Cache `catalog = mergeActionSets(own.map((item) => item.descriptor), executors)`. For each listing, `freezeListing` creates `Object.freeze({ ...listing, target: Object.freeze({ ...listing.target }) })`; `actions()` returns `Object.freeze(catalog.map(freezeListing))`. Keep `byId: Map<string, Executor>` for `executorOf`. `ownActions()` returns `Object.freeze(own.map(({ descriptor }) => descriptor))`. Seed `known`/`ids` from the full `restore` array, seed this compose inbox with `restoreInboxItems(restore, { kind:'compose' })`, and set `admissionSeq` to that length. `inbox()` maps `[...this.items, ...executors.flatMap((executor) => executor.inbox())]` through `freezeItem`, where `freezeItem = (item) => Object.freeze({ ...item, target: Object.freeze({ ...item.target }) })`, and returns `Object.freeze(list)` so the array, every item, and every target are frozen; `claim`/`submit`/`runOwn`/`recordResult` are implemented in Task 5, so this task can return `[]` for `claim()` and a `queued` stub for `submit()` to let the module compile.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-actions.spec.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/compose-actions.spec.ts
git commit -m "feat(executor): aggregate actions and inboxes"
```

---

### Task 5: Compose submit, own claim, runOwn, results, and close

**Files:**
- Modify: `packages/core/dsh-invest-executor/src/compose.ts`
- Create: `packages/core/dsh-invest-executor/tests/compose-queue.spec.ts`

**Interfaces:**
- Consumes: `assertActionCallTarget`, `ActionSetError`, `InboxItem`, `ExecutorReceipt`, `ApprovalStamp`, `PendingExecutorEvent`.
- Produces the runtime half of `ComposeExecutor`:
  - `submit(call)` validates, appends `action/call`, then routes by owner: a compose target inserts a `pending` item into the compose inbox; an executor target calls `executor.submit(call)` and never inserts anything into the compose inbox. It never calls `pumpOne` and never executes (the loop owns pumping) and returns `{ actionId, status:'queued' }`.
  - `claim(admission)` claims **only** compose-owned pending items and returns them in admission order; `claim('next-step')` also returns compose-owned pending `inject` items, and never returns an executor-owned item.
  - `runOwn(call)` executes a compose-owned action already present in the compose inbox (pending or claimed), appends exactly one `action/result`, settles it, and returns `{ status, data? }`. Executor targets throw `foreign-target`.
  - `recordResult(actionId, receipt, approval?)` maps `accepted|filled → accepted`, `rejected → rejected`, `unknown → unknown`; `queued`/`pending` are **not results** and throw `bad-admission`. It appends exactly one `action/result` for a known actionId (including one an executor already settled) and settles the compose item when the item is compose-owned.
  - `append(event)` is the single write seam for the loop; after `close()` it throws `closed`.
  - `close()` sets closed first, closes all executors exactly once via one shared promise, and is idempotent; `actions()`/`inbox()` stay readable.
- `submit` accepts compose targets only when an own action has the same name; executor targets only when `executorOf(target)` exists and that executor's catalog contains the name.
- Validation order for `submit`: closed → target shape → admission → duplicate actionId → name/owner. Validation order for `recordResult`: closed → known actionId → result status (`queued`/`pending` are `bad-admission`) → no prior result. Nothing is appended on failure.
- `runOwn` turns a thrown `execute` into `{ status:'rejected', data:{ error: message } }`; no raw error object escapes.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { actionCallOf, createComposeExecutor, type OwnAction } from '../src/compose.ts';
import type { ApprovalStamp, PendingExecutorEvent } from '../src/contract.ts';
import { account, call, fakeExecutor, ownDesc } from './helpers/fixtures.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const APPROVAL: ApprovalStamp = { outcome: 'approved', decidedBy: 'u', decidedAt: 2, decisionSource: 'human', policy: 'human-approval', deadline: 1000 };

function build(execute: OwnAction['execute'] = async () => ({ status: 'accepted', data: { paused: true } })) {
  const appended: PendingExecutorEvent[] = [];
  const executor = fakeExecutor('e1', account('a1'));
  const compose = createComposeExecutor({
    ownActions: [{ descriptor: ownDesc('compose.pause'), execute }],
    executors: [executor],
    append: async (event) => { appended.push(event); },
    now: () => 100,
  });
  return { compose, appended, executor };
}

it('queues an executor call in the executor inbox without executing or touching the compose inbox', async () => {
  const { compose, executor, appended } = build();
  await expect(compose.submit(call('order.place', E1, { actionId: 'a' }))).resolves.toEqual({ actionId: 'a', status: 'queued' });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox().map((entry) => entry.actionId)).toEqual(['a']);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.owner])).toEqual([['a', 'executor']]);
  expect(compose.claim('next-step')).toEqual([]);
  expect(appended.map((event) => event.type)).toEqual(['action/call']);
  expect(appended[0]?.data).toMatchObject({ actionId: 'a', name: 'order.place', admission: 'next-step', target: E1 });
  expect(actionCallOf(compose.inbox()[0]!)).toMatchObject({ actionId: 'a', name: 'order.place', target: E1 });
});

it('queues a compose call in the compose inbox and claims only that one', async () => {
  const { compose, executor } = build();
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'p' }));
  expect(compose.claim('next-step').map((entry) => [entry.actionId, entry.owner])).toEqual([['p', 'compose']]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['p', 'claimed'], ['a', 'pending']]);
  expect(executor.calls).toEqual([]);
});

it('rejects a missing target, a foreign executor, an unknown action, a bad admission, and a duplicate id', async () => {
  const { compose, appended, executor } = build();
  await expect(compose.submit({ ...call('order.place', E1), target: undefined as never })).rejects.toMatchObject({ code: 'missing-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'missing', accountId: 'a1' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a2' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.submit(call('order.unknown', E1))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.submit(call('compose.unknown', { kind: 'compose' }))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.submit({ ...call('order.place', E1, { actionId: 'a' }), admission: 'later' as never })).rejects.toMatchObject({ code: 'bad-admission' });
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await expect(compose.submit(call('order.place', E1, { actionId: 'a' }))).rejects.toMatchObject({ code: 'duplicate' });
  expect(appended).toHaveLength(1);
  expect(executor.inbox()).toHaveLength(1);
});

it('keeps next-turn items out of next-step and defers the executor one to its own claim', async () => {
  const { compose, executor } = build();
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'c', admission: 'next-turn' }));
  await compose.submit(call('order.place', E1, { actionId: 't', admission: 'next-turn' }));
  expect(compose.claim('next-step')).toEqual([]);
  expect(compose.claim('next-turn').map((entry) => entry.actionId)).toEqual(['c']);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.claim('next-turn').map((entry) => entry.actionId)).toEqual(['t']);
});

it('runs a claimed compose action once and refuses a settled item', async () => {
  const { compose, appended } = build();
  const pause = call('compose.pause', { kind: 'compose' }, { actionId: 'p' });
  await compose.submit(pause);
  compose.claim('next-step');
  await expect(compose.runOwn(pause)).resolves.toEqual({ status: 'accepted', data: { paused: true } });
  expect(appended.filter((event) => event.type === 'action/result')).toHaveLength(1);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'p', status: 'accepted', data: { paused: true } });
  await expect(compose.runOwn(pause)).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.runOwn(call('order.place', E1))).rejects.toMatchObject({ code: 'foreign-target' });
});

it('records one result per actionId, including an item an executor already settled', async () => {
  const { compose, appended, executor } = build();
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await executor.pumpOne();
  expect(executor.inbox()).toEqual([]);
  await compose.recordResult('a', { requestId: 'r1', status: 'filled', data: { filledQty: 1 } }, APPROVAL);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'a', status: 'accepted', data: { filledQty: 1 }, approval: APPROVAL });
  await expect(compose.recordResult('a', { requestId: 'r2', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.recordResult('missing', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.recordResult('a', { requestId: 'r3', status: 'queued' })).rejects.toMatchObject({ code: 'bad-admission' });
});

it('restores a pending compose item and still accepts the result of a restored executor item', async () => {
  const appended: PendingExecutorEvent[] = [];
  const projectedExecutorItem = { actionId: 'x', name: 'order.place', target: E1, actor: 'human' as const, admission: 'next-step' as const, args: {}, status: 'pending' as const, seq: 1, time: 1 };
  const restoredExecutor = fakeExecutor('e1', account('a1'), { restore: [projectedExecutorItem] });
  const compose = createComposeExecutor({
    ownActions: [{ descriptor: ownDesc('compose.pause'), execute: async () => ({ status: 'accepted' }) }],
    executors: [restoredExecutor],
    append: async (event) => { appended.push(event); },
    restore: [projectedExecutorItem],
    now: () => 100,
  });
  expect(compose.inbox().map((entry) => entry.actionId)).toEqual(['x']);
  await restoredExecutor.pumpOne();
  await compose.recordResult('x', { requestId: 'r', status: 'accepted' });
  expect(appended.at(-1)?.data).toEqual({ actionId: 'x', status: 'accepted' });
});

it('appends through the single seam and closes every executor once', async () => {
  const { compose, appended, executor } = build();
  await compose.append({ type: 'turn/start', data: { turn: 1 } });
  expect(appended.at(-1)?.type).toBe('turn/start');

  await Promise.all([compose.close(), compose.close()]);
  expect(executor.closed).toBe(1);
  expect(() => compose.claim('next-step')).toThrow('closed');
  await expect(compose.submit(call('order.place', E1))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.runOwn(call('compose.pause', { kind: 'compose' }))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.recordResult('a', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.append({ type: 'title/title', data: {} })).rejects.toMatchObject({ code: 'closed' });
  expect(compose.actions().length).toBe(3);
  expect(compose.inbox()).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-queue.spec.ts`
Expected: FAIL — `submit`/`claim`/`runOwn`/`recordResult` are not implemented.

- [ ] **Step 3: Implement the runtime half**

Keep `items: InboxItem[]` (compose-owned) and `known: Set<string>`/`ids: Set<string>`/`results: Set<string>` for every submitted or restored actionId (`known` = a result may be recorded, `ids` = duplicate detection, `results` = already recorded). `submit` builds the `action/call` data exactly `{ actionId, name, actor, admission, target, args, ...(rationale === undefined ? {} : { rationale }) }`, appends **before** inserting, then routes: compose → `{ ...call, owner:'compose', status:'pending', seq: ++admissionSeq, time: now() }` plus `known`/`ids`; executor → `await executor.submit(call)` plus `known`/`ids` (nothing enters the compose inbox). `claim` filters `items` by `owner:'compose'`, `status:'pending'`, and the admission rule, sorts by `seq`, mutates `status = 'claimed'`, and returns frozen copies. `recordResult` checks closed → known → the receipt is a result status → not already resulted → append → mark resulted → settle the compose item when present. `runOwn` checks closed, target kind, own descriptor, inbox item, and status; calls `execute`; catches errors into `{ status:'rejected', data:{ error } }`; then calls `recordResult` with `{ requestId: \`own:${actionId}\`, status, data }`. `append` chains nothing (the loop owns its write chain) but checks `closed`. `close` stores `closePromise` and returns it.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-queue.spec.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/tests/compose-queue.spec.ts
git commit -m "feat(executor): route submit into the addressed inbox"
```

---

### Task 6: Provider registry and restore pass-through

**Files:**
- Create: `packages/core/dsh-invest-executor/src/registry.ts`
- Create: `packages/core/dsh-invest-executor/tests/registry.spec.ts`
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `registry.ts`)

**Interfaces:**
- Produces:
  - `interface ExecutorProviderRegistration { pluginId: string; kind: string; factory: ExecutorFactory }`
  - `class ExecutorRegistryError extends Error { readonly code: 'duplicate' | 'unknown-provider' | 'bad-factory' | 'closed' }`
  - `class ExecutorRegistry { register(registration): () => void; create(executorId: string, pluginId: string, kind: string, mode: ExecutorMode, account: ExecutorAccount, restore?: readonly InboxItem[]): Executor; list(): readonly string[]; close(): Promise<void> }`
- `register` keys `${pluginId}/${kind}`; duplicate throws `duplicate`; disposer removes only the identical registration and is idempotent.
- `create` throws `unknown-provider` when `(pluginId, kind)` is absent, `duplicate` when `executorId` was already created, `bad-factory` when `factory.create` returns an executor with a different `executorId` or accountId, and `closed` after `close`.
- `create` forwards `restore` to `factory.create({ executorId, mode, account, restore })`; the registry never filters it (the executor's own `restoreInboxItems` does, by target).
- `close` closes every created executor once (one shared promise) and makes later `create` throw `closed`; registry disposal does not close already-created executors.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { ExecutorRegistry } from '../src/registry.ts';
import type { ExecutorFactory, InboxItem } from '../src/contract.ts';
import { account, fakeExecutor, item } from './helpers/fixtures.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;

function factory(pluginId = 'binance', kind = 'perp'): ExecutorFactory {
  return {
    kind,
    create: ({ executorId, account: accountValue }) => fakeExecutor(executorId, accountValue, { pluginId, kind }),
  };
}

it('registers one provider kind, creates an executor, and disposes idempotently', () => {
  const registry = new ExecutorRegistry();
  const dispose = registry.register({ pluginId: 'binance', kind: 'perp', factory: factory() });
  expect(registry.list()).toEqual(['binance/perp']);
  expect(registry.create('e1', 'binance', 'perp', 'paper', account('a1')).executorId).toBe('e1');
  expect(() => registry.create('e2', 'binance', 'spot', 'paper', account('a2'))).toThrow('unknown-provider');
  dispose();
  dispose();
  expect(registry.list()).toEqual([]);
  expect(() => registry.create('e3', 'binance', 'perp', 'paper', account('a3'))).toThrow('unknown-provider');
});

it('rejects a duplicate provider kind and a duplicate executor id', () => {
  const registry = new ExecutorRegistry();
  registry.register({ pluginId: 'binance', kind: 'perp', factory: factory() });
  expect(() => registry.register({ pluginId: 'binance', kind: 'perp', factory: factory() })).toThrow('duplicate');
  registry.create('e1', 'binance', 'perp', 'paper', account('a1'));
  expect(() => registry.create('e1', 'binance', 'perp', 'paper', account('a1'))).toThrow('duplicate');
});

it('rejects a factory that returns a foreign executor identity', () => {
  const registry = new ExecutorRegistry();
  registry.register({ pluginId: 'binance', kind: 'perp', factory: { kind: 'perp', create: () => fakeExecutor('wrong', account('a1')) } });
  expect(() => registry.create('e1', 'binance', 'perp', 'paper', account('a1'))).toThrow('bad-factory');
});

it('closes every created executor once and refuses later creates', async () => {
  const registry = new ExecutorRegistry();
  registry.register({ pluginId: 'binance', kind: 'perp', factory: factory() });
  const executor = registry.create('e1', 'binance', 'perp', 'paper', account('a1'));
  await Promise.all([registry.close(), registry.close()]);
  expect((executor as ReturnType<typeof fakeExecutor>).closed).toBe(1);
  expect(() => registry.create('e2', 'binance', 'perp', 'paper', account('a2'))).toThrow('closed');
});

it('forwards restore to the factory so the executor can rebuild its own inbox', () => {
  const seen: Array<readonly InboxItem[] | undefined> = [];
  const registry = new ExecutorRegistry();
  registry.register({
    pluginId: 'binance', kind: 'perp',
    factory: { kind: 'perp', create: (config) => { seen.push(config.restore); return fakeExecutor(config.executorId, config.account, { restore: config.restore }); } },
  });
  const restore = [item('a', E1)];
  const created = registry.create('e1', 'binance', 'perp', 'paper', account('a1'), restore);
  expect(seen).toEqual([restore]);
  expect(created.inbox().map((entry) => entry.actionId)).toEqual(['a']);
});

it('lists registered kinds in registration order', () => {
  const registry = new ExecutorRegistry();
  registry.register({ pluginId: 'binance', kind: 'spot', factory: factory('binance', 'spot') });
  registry.register({ pluginId: 'binance', kind: 'perp', factory: factory() });
  expect(registry.list()).toEqual(['binance/spot', 'binance/perp']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/registry.spec.ts`
Expected: FAIL — `ExecutorRegistry` is not exported.

- [ ] **Step 3: Implement the registry**

Use `Map<string, ExecutorProviderRegistration>` and `Map<string, Executor>`; `list()` returns `[...registrations.keys()]`; `create` calls `factory.create({ executorId, mode, account, restore })`, validates `executor.executorId === executorId` and `executor.account.accountId === account.accountId`, then stores it. `close` sets a closed flag before awaiting `Promise.all([...instances.values()].map((executor) => executor.close()))`. Do not import provider packages.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/registry.spec.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/registry.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/registry.spec.ts
git commit -m "feat(executor): add a provider registry that carries restore"
```

---

## Cross-plan Dependencies (this plan does not modify them)

| Plan | Requirement |
|---|---|
| 00 workspace | The package skeleton exists; its `package.json` gains `dsh-invest-executor-session-format` and `dsh-invest-executor-session-projection` as `dependencies`, the `./contract` export stays, and the lockfile gains both links. |
| 01 session-format | `ActionTarget` already has the `compose`/`executor` variants this plan keys on. No new event is needed: `queued`/`pending` receipts are runtime states, and plan 08 never writes them as `action/result.status`. `venue/*` guards must keep accepting the worker's payloads (`requestId`, `executorId`, `accountId`, `mode`, `actionId`). |
| 05 projection | Its `InboxItem` is the base of this plan's `InboxItem`; it should eventually grow `readonly owner: ActionOwner` itself. Until then this plan extends it locally, so **05 needs no edit**. Its cold fold emits only `pending`/`settled` rows; that is exactly what `restoreInboxItems` consumes. |
| 08 core-executor-loop | Calls `executor.pumpOne(authorize)` inside the clock turn, writes one step per pumped item, and uses `nextInboxItem` to number the step before pumping. It claims compose-owned items with `compose.claim` and executor-owned `next-turn` items with `executor.claim('next-turn')`. It never calls `executor.submit` directly. |
| 09 api-bridge | `inbox()` is the aggregate read; `submit` only reaches Compose, which routes into the addressed owner inbox. The Bridge never sees an executor instance. |
| 14 wiring | Build each executor with `createExecutorWorker` (or an equivalent that keeps the same claim/pump/venue semantics) and pass the **same serialized session writer** as `append` that `createComposeExecutor` uses. Create Compose with `restore: <all projected pending action/call rows>` and pass each executor's filtered slice through `registry.create(..., restore)` (filter with `restoreInboxItems(rows, ownerOf(target))`). Create one loop per session on that Compose and pass the host's `authorize` seam if the host owns risk/approval. Do not add a sidecar inbox file. |
| 10/13 API/client | They read the projection snapshot, not the runtime inbox; a runtime aggregate read is only for the Bridge. `InboxView.owner` is optional and not required by this plan. |

## Out of Scope

- Persisting an inbox: restart rebuilds from the projection's pending `action/call` rows by target; there is no sidecar, no second log, and no claim event.
- A second execution path: `pumpOne` is the only one; `submit` is queue-only.
- A per-executor clock or timer: one session clock drives every executor through the loop.
- Strategy, risk policy content, and provider protocol knowledge.
