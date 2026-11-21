# Core Executor Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `dsh-invest-executor`: the Executor contract, action sets, provider registry, ComposeExecutor, aggregate actions/inbox, target validation, and result recording.

**Architecture:** An ordinary Executor is a provider-owned per-account driver with its own actions and account. ComposeExecutor is the session-level driver: it owns `ownActions()`, aggregates `executor.actions()` into one variant-preserving catalog, owns the unique inbox, validates and routes executor-level actions, records results, and appends every event through one narrow sink. Providers implement only the contract; Compose never imports a provider package.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor-session-format` (event types and `ActionTarget`), `dsh-invest-executor-session-projection` (`InboxItem` type only), Node `^22.19.0 || >=24.0.0`, no provider runtime dependency.

**Spec:** `docs/invest/index.html` §03.5/§07/§11.1/§13.5.

## Global Constraints

- `ExecutorSession` ↔ `ComposeExecutor` is 1:1; this package creates the driver, not the log.
- `compose.actions() = ownActions() + all executor.actions()`, preserving owner/target/variant. The same `order.place` on two executors is two variants and must never be flattened.
- Each Executor has exactly one paper/live `ExecutorAccount`; composition is fixed at construction.
- The Bridge is the only external adapter and calls only `compose.actions()`, `compose.submit()`, `compose.inbox()`.
- Executor actions are not exposed directly to Bridge/agent/UI; only `compose.actions()` is.
- A missing/foreign target, unknown action, bad admission, or duplicate actionId rejects before any event append.
- Compose-level actions are never routed to an executor; executor-level actions never bypass Compose.
- ComposeExecutor is the single writer: the loop appends turn/step/venue/risk events through `compose.append()`, not through a second sink.
- Provider packages may depend on the `./contract` export only; they must not import the Compose runtime.
- No LLM, no strategy decision, no direct venue protocol in this package.
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- A missing target, an unknown executor, or an account mismatch must reject before inbox insertion and before `action/call`.
- Perp and spot `order.place` must remain two variants with distinct `actionId`/target; a compose action must never be handed to an executor.
- A provider descriptor that claims `owner:'compose'` must fail session creation, not be silently rewritten.
- A receipt for an unknown actionId must reject, not be dropped; a second result for a settled action must not append a second `action/result`.
- A claimed item must stay visible in `inbox()` with `status:'claimed'`; an `inject` item must be drained by the next `claim('next-step')`.
- `close()` must close every executor exactly once and make later submit/claim/append fail with `closed`.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/contract.ts` | Executor/action/account/receipt types, `ActionTarget` re-export, `executorActionKey`, `ComposeError`, event-sink type | `ActionTarget`, `ExecutorEvent` from session-format | `ExecutorMode`, `ActionActor`, `Admission`, `ActionOwner`, `RiskClass`, `ExecutorAccount`, `ActionDescriptor`, `ActionCall`, `ActionListing`, `ApprovalStamp`, `ExecutorReceipt`, `Executor`, `ExecutorFactory`, `ExecutorSummary`, `PendingExecutorEvent`, `ComposeError`, `executorActionKey` |
| `src/action-set.ts` | Merge own + executor descriptors without flattening; validate owner/target | `contract.ts` | `ActionSetError`, `ExecutorActionSource`, `mergeActionSets`, `assertActionCallTarget` |
| `src/compose.ts` | ComposeExecutor construction, aggregate catalog, inbox admission/claim, submit routing, `runOwn`, `recordResult`, `append`, `close` | contract, action-set, `InboxItem` type | `OwnAction`, `OwnActionResult`, `ClaimableAdmission`, `ComposeExecutor`, `ComposeExecutorOptions`, `createComposeExecutor`, `actionCallOf` |
| `src/registry.ts` | `(pluginId, kind)` provider registry, executor instance lifecycle | contract | `ExecutorProviderRegistration`, `ExecutorRegistryError`, `ExecutorRegistry` |
| `src/index.ts` | Package surface; no logic | all above | re-exports the names above |
| `tests/helpers/fixtures.ts` | Account/call/descriptor/fake executor fixtures | contract | `account`, `desc`, `ownDesc`, `call`, `fakeExecutor` |
| `package.json` / `tsconfig.tests.json` | Workspace deps (`session-format`, `session-projection`), `./contract` export, test-project inclusion (plan 00 owns the two tsconfigs) | — | — |

**Failure codes and effects**

| Code | Raised by | Appended before failure? |
|---|---|---|
| `missing-target` | `submit`, `assertActionCallTarget` | no |
| `foreign-target` | `submit` (unknown executor / account mismatch), `runOwn` (non-compose target) | no |
| `unknown-action` | `submit` (name not in the target's catalog), `runOwn`, `recordResult` | no |
| `bad-admission` | `submit` | no |
| `duplicate` | `submit` (same actionId), `mergeActionSets` (same variant key), registry duplicate | no |
| `bad-owner` | `mergeActionSets` / session construction | no session created |
| `invalid-composition` | `createComposeExecutor` (empty/duplicate executorId/accountId) | no session created |
| `closed` | `submit`, `claim`, `runOwn`, `recordResult`, `append` after `close()` | no |
| `unknown-provider` / `bad-factory` | `ExecutorRegistry.create` | no executor instance |

Every error message starts with its code (for example `bad-owner: executor "e1" returned a compose-owned action`) so `toThrow('bad-owner')` is a valid assertion and logs stay stable.

**Runtime state transitions**

| Object | From | Trigger | To |
|---|---|---|---|
| `InboxItem` | `pending` | `claim(admission)` | `claimed` (still returned by `inbox()`) |
| `InboxItem` | `pending`/`claimed` | `recordResult` / `runOwn` success | `settled` + `result` |
| `ComposeExecutor` | open | `close()` | closed (idempotent, same promise) |
| `ExecutorRegistry` | open | `close()` | closed; later `create` throws `closed` |

---

**Cross-package imports:** `dsh-invest-executor` is imported by `dsh-invest-executor-loop` (`ComposeExecutor`, `InboxItem`, `PendingExecutorEvent`), `dsh-invest-executor-bridge` (`ComposeExecutor`, `ActionCall`, `ActionListing`, `InboxItem`), and the API/client packages (`ActionCall`, `ActionTarget`, `ActionListing`, `ExecutorMode`). Providers may import `dsh-invest-executor/contract` only. This package imports `ActionTarget`/`ExecutorEvent` from session-format and `InboxItem` from session-projection.


### Task 1: Executor contract, keying, and package export

**Files:**
- Create: `packages/core/dsh-invest-executor/src/contract.ts`
- Create: `packages/core/dsh-invest-executor/src/index.ts`
- Create: `packages/core/dsh-invest-executor/tests/contract.spec.ts`
- Modify: `packages/core/dsh-invest-executor/package.json` (add `dependencies` for `dsh-invest-executor-session-format` and `dsh-invest-executor-session-projection`; add `exports["./contract"]`)
- Modify: `packages/core/dsh-invest-executor/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ActionTarget`, `ExecutorEvent` from `dsh-invest-executor-session-format`.
- Produces (exact names later plans import):
  - `type ExecutorMode = 'paper' | 'live'`
  - `type ActionActor = 'human' | 'agent' | 'loop' | 'automation'`
  - `type Admission = 'immediate' | 'next-step' | 'next-turn' | 'inject'`
  - `type ActionOwner = 'compose' | 'executor'`
  - `type RiskClass = 'display' | 'write' | 'danger'`
  - `interface ExecutorAccount { accountId: string; mode: ExecutorMode; venue: string; accountRef: string; currency?: string }`
  - `interface ActionDescriptor { name: string; owner: ActionOwner; inputSchema: Readonly<Record<string, unknown>>; riskClass: RiskClass; admission?: Admission; available?: boolean }`
  - `interface ActionCall { actionId: string; name: string; actor: ActionActor; admission: Admission; target: ActionTarget; args: unknown; rationale?: string }`
  - `interface ActionListing extends ActionDescriptor { actionId: string; target: ActionTarget; executorId?: string; accountId?: string; kind?: string; mode?: ExecutorMode }`
  - `interface ApprovalStamp { outcome: 'approved' | 'rejected' | 'timeout'; decidedBy: string; decidedAt: number; decisionSource: 'human' | 'agent' | 'timeout' | 'policy'; policy: string; deadline: number }`
  - `interface ExecutorReceipt { requestId: string; status: 'accepted' | 'filled' | 'rejected' | 'unknown'; data?: unknown; approval?: ApprovalStamp }`
  - `interface Executor { readonly executorId: string; readonly pluginId: string; readonly kind: string; readonly account: ExecutorAccount; readonly health?: 'ok' | 'degraded'; actions(): readonly ActionDescriptor[]; submit(call: ActionCall): Promise<ExecutorReceipt>; close(): Promise<void> }`
  - `interface ExecutorFactory { readonly kind: string; create(config: { executorId: string; mode: ExecutorMode; account: ExecutorAccount }): Executor }`
  - `interface ExecutorSummary { executorId: string; pluginId: string; kind: string; mode: ExecutorMode; accountId: string; venue: string; health: 'ok' | 'degraded' }`
  - `type PendingExecutorEvent = Omit<ExecutorEvent, 'seq' | 'time'>`
  - `class ComposeError extends Error { readonly code: 'missing-target' | 'foreign-target' | 'unknown-action' | 'bad-admission' | 'duplicate' | 'bad-owner' | 'invalid-composition' | 'closed' }`
  - `executorActionKey(listing: Pick<ActionListing, 'owner' | 'name' | 'target'>): string`
- `ActionListing.actionId` is the stable **variant** id `executorActionKey(...)`; action/call instance ids remain caller-supplied and unique in the inbox. This is what keeps two `order.place` variants distinct.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { ComposeError, executorActionKey } from '../src/contract.ts';

it('keys a variant by owner, name, and target', () => {
  expect(executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' } }))
    .toBe('executor:order.place:e1:a1');
  expect(executorActionKey({ owner: 'compose', name: 'compose.pause', target: { kind: 'compose' } }))
    .toBe('compose:compose.pause:');
});

it('keeps two executor variants distinct', () => {
  const perp = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' } });
  const spot = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'e2', accountId: 'a2' } });
  expect(perp).not.toBe(spot);
});

it('carries a stable compose error code', () => {
  expect(new ComposeError('foreign-target', 'x')).toMatchObject({ code: 'foreign-target', name: 'ComposeError' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: FAIL — `../src/contract.ts` cannot be resolved.

- [ ] **Step 3: Implement the contract and exports**

`import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format'` and `export type { ActionTarget }`. `ComposeError` sets `this.name = 'ComposeError'` and starts its message with the code. Implement `executorActionKey` as `${owner}:${name}:${target.kind === 'executor' ? \`${target.executorId}:${target.accountId}\` : ''}`. Add the two workspace dependencies, the `./contract` export (`{ "types": "./src/contract.ts", "import": "./src/contract.ts" }`), and the test include; run `pnpm install` from the repo root. `src/index.ts` re-exports `./contract.ts` for now.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/contract.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor run typecheck`
Expected: PASS.

```bash
git add packages/core/dsh-invest-executor
git commit -m "feat(executor): define executor contract"
```

---

### Task 2: Action sets without flattening and target validation

**Files:**
- Create: `packages/core/dsh-invest-executor/src/action-set.ts`
- Create: `packages/core/dsh-invest-executor/tests/action-set.spec.ts`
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
    { kind: 'executor', executorId: 'e1', accountId: 'a1' },
    { kind: 'executor', executorId: 'e2', accountId: 'a2' },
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
  expect(() => assertActionCallTarget({ target: { kind: 'executor', executorId: 'e1', accountId: '' } })).toThrow('missing-target');
  expect(() => assertActionCallTarget({ target: { kind: 'host' } as never })).toThrow('foreign-target');
  expect(() => assertActionCallTarget(call('order.place', { kind: 'executor', executorId: 'e1', accountId: 'a1' }))).not.toThrow();
  expect(() => assertActionCallTarget(call('compose.pause', { kind: 'compose' }))).not.toThrow();
});
```

`tests/helpers/fixtures.ts` is created in this step:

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
  options: { pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[]; receipt?: ExecutorReceipt; fail?: Error } = {},
): Executor & { calls: ActionCall[]; closed: number } {
  const calls: ActionCall[] = [];
  let closed = 0;
  return {
    executorId,
    pluginId: options.pluginId ?? 'binance',
    kind: options.kind ?? 'perp',
    account: accountValue,
    actions: () => options.actions ?? [desc('order.place'), desc('order.cancel')],
    submit: async (actionCall) => {
      calls.push(actionCall);
      if (options.fail !== undefined) throw options.fail;
      return options.receipt ?? { requestId: `r-${calls.length}`, status: 'accepted' };
    },
    close: async () => { closed += 1; },
    get calls() { return calls; },
    get closed() { return closed; },
  };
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

### Task 3: ComposeExecutor construction and aggregate catalog

**Files:**
- Create: `packages/core/dsh-invest-executor/src/compose.ts`
- Create: `packages/core/dsh-invest-executor/tests/compose-actions.spec.ts`
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `compose.ts`)

**Interfaces:**
- Consumes: `mergeActionSets`, `ActionSetError`, `Executor`, `ExecutorSummary`, `InboxItem`.
- Produces:
  - `interface OwnAction { descriptor: ActionDescriptor; execute(call: ActionCall): Promise<{ status: 'accepted' | 'rejected'; data?: unknown }> | { status: 'accepted' | 'rejected'; data?: unknown } }`
  - `interface ComposeExecutorOptions { ownActions: readonly OwnAction[]; executors: readonly Executor[]; append: (event: PendingExecutorEvent) => Promise<void>; now?: () => number }`
  - `interface ComposeExecutor { ownActions(): readonly ActionDescriptor[]; actions(): readonly ActionListing[]; executors(): readonly ExecutorSummary[]; executorOf(target: ActionTarget): Executor | undefined; inbox(): readonly InboxItem[]; claim(admission: ClaimableAdmission): readonly InboxItem[]; submit(call: ActionCall): Promise<{ actionId: string; status: 'queued' }>; runOwn(call: ActionCall): Promise<OwnActionResult>; recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void>; append(event: PendingExecutorEvent): Promise<void>; close(): Promise<void> }`
  - `type ClaimableAdmission = 'immediate' | 'next-step' | 'next-turn'`
  - `type OwnActionResult = { status: 'accepted' | 'rejected'; data?: unknown }`
  - `createComposeExecutor(options: ComposeExecutorOptions): ComposeExecutor`
- Construction validates the composition before exposing it: at least one executor (`invalid-composition`), unique `executorId`, unique `accountId`, unique own-action name (`duplicate`), and the full merged catalog (`bad-owner`/`duplicate` from `mergeActionSets`). The catalog is computed once because composition is fixed; `actions()` returns a new frozen copy each call.
- `executors()` returns header-order summaries with `health = executor.health ?? 'ok'`.
- `executorOf(target)` returns the executor only for an executor target with a matching `accountId`; compose targets return `undefined`.
- `inbox()` initially empty; items use `seq` as an **admission counter** (not log seq) and `time = now()`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createComposeExecutor, type OwnAction } from '../src/compose.ts';
import { account, call, fakeExecutor, ownDesc } from './helpers/fixtures.ts';

const PAUSE: OwnAction = {
  descriptor: ownDesc('compose.pause'),
  execute: async () => ({ status: 'accepted', data: { paused: true } }),
};

function build(executors = [fakeExecutor('e1', account('a1'))]) {
  const appended: unknown[] = [];
  return {
    compose: createComposeExecutor({ ownActions: [PAUSE], executors, append: async (event) => { appended.push(event); }, now: () => 100 }),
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
    owner: 'executor',
    executorId: 'e1',
    accountId: 'a1',
    kind: 'perp',
    mode: 'paper',
  });
});

it('summarizes executors in header order and resolves a target only with a matching account', () => {
  const e1 = fakeExecutor('e1', account('a1'));
  const e2 = fakeExecutor('e2', account('a2', 'live'), { pluginId: 'longbridge', kind: 'hk' });
  const { compose } = build([e1, e2]);
  expect(compose.executors()).toEqual([
    { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' },
    { executorId: 'e2', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', health: 'ok' },
  ]);
  expect(compose.executorOf({ kind: 'executor', executorId: 'e1', accountId: 'a1' })).toBe(e1);
  expect(compose.executorOf({ kind: 'executor', executorId: 'e1', accountId: 'a2' })).toBeUndefined();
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
    ownActions: [],
    executors: [fakeExecutor('e1', account('a1')), fakeExecutor('e1', account('a2'))],
    append: async () => {},
  })).toThrow('invalid-composition');
  expect(() => createComposeExecutor({
    ownActions: [],
    executors: [fakeExecutor('e1', account('a1')), fakeExecutor('e2', account('a1'))],
    append: async () => {},
  })).toThrow('invalid-composition');
});

it('fails session creation when a provider action claims compose ownership', () => {
  const bad = fakeExecutor('e1', account('a1'), { actions: [{ ...ownDesc('order.place') }] });
  expect(() => createComposeExecutor({ ownActions: [], executors: [bad], append: async () => {} })).toThrow('bad-owner');
});

it('rejects a duplicate own action name at construction', () => {
  expect(() => createComposeExecutor({ ownActions: [PAUSE, PAUSE], executors: [fakeExecutor('e1', account('a1'))], append: async () => {} }))
    .toThrow('duplicate');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-actions.spec.ts`
Expected: FAIL — `createComposeExecutor` is not exported.

- [ ] **Step 3: Implement construction and the catalog**

Validate duplicate `executorId`/`accountId` with `Set`s before calling `mergeActionSets`. Cache `catalog = mergeActionSets(own.map((item) => item.descriptor), executors)`. For each listing, `freezeListing` creates `Object.freeze({ ...listing, target: Object.freeze({ ...listing.target }) })`; `actions()` returns `Object.freeze(catalog.map(freezeListing))`. Keep `byId: Map<string, Executor>` for `executorOf`. `ownActions()` returns `Object.freeze(own.map(({ descriptor }) => descriptor))`. `inbox()`/`claim()` are implemented in Task 4; this task can return `[]`/`[]` so the module compiles, then Task 4 replaces them.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-actions.spec.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/compose-actions.spec.ts
git commit -m "feat(executor): expose the compose action catalog"
```

---

### Task 4: Submit, inbox, claim, and target routing

**Files:**
- Modify: `packages/core/dsh-invest-executor/src/compose.ts`
- Create: `packages/core/dsh-invest-executor/tests/compose-submit.spec.ts`

**Interfaces:**
- Consumes: `assertActionCallTarget`, `ActionSetError`, `InboxItem`, `PendingExecutorEvent`.
- Produces the runtime half of `ComposeExecutor`:
  - `submit(call)` validates, appends `action/call`, then inserts a `pending` `InboxItem`; it never calls `executor.submit` (the loop owns dispatch) and returns `{ actionId, status:'queued' }`.
  - `claim(admission)` marks matching pending items `claimed` and returns them in admission order. `claim('next-step')` also returns pending `inject` items; `inject` is never claimable by itself. Claimed items remain in `inbox()`.
  - `inbox()` returns every item not yet settled, in admission order.
  - `actionCallOf(item)` rebuilds the call from the item (used by the loop).
- `submit` accepts compose targets only when an own action has the same name; executor targets only when `executorOf(target)` exists and that executor's catalog contains the name.
- Validation order: closed → target shape → admission → duplicate actionId → name/owner. Nothing is appended on failure.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { actionCallOf, createComposeExecutor, type OwnAction } from '../src/compose.ts';
import type { PendingExecutorEvent } from '../src/contract.ts';
import { account, call, fakeExecutor, ownDesc } from './helpers/fixtures.ts';

const TARGET = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;
const PAUSE: OwnAction = { descriptor: ownDesc('compose.pause'), execute: async () => ({ status: 'accepted' }) };

function build() {
  const appended: PendingExecutorEvent[] = [];
  const executor = fakeExecutor('e1', account('a1'));
  const compose = createComposeExecutor({ ownActions: [PAUSE], executors: [executor], append: async (event) => { appended.push(event); }, now: () => 100 });
  return { compose, appended, executor };
}

it('queues executor and compose actions, appends action/call, and does not dispatch', async () => {
  const { compose, appended, executor } = build();
  await expect(compose.submit(call('order.place', TARGET, { actionId: 'a' }))).resolves.toEqual({ actionId: 'a', status: 'queued' });
  await expect(compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'p' }))).resolves.toEqual({ actionId: 'p', status: 'queued' });

  expect(appended.map((event) => event.type)).toEqual(['action/call', 'action/call']);
  expect(appended[0]?.data).toMatchObject({ actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: TARGET, args: {} });
  expect(compose.inbox().map((item) => item.target.kind)).toEqual(['executor', 'compose']);
  expect(executor.calls).toHaveLength(0);
  expect(actionCallOf(compose.inbox()[0]!)).toMatchObject({ actionId: 'a', name: 'order.place', target: TARGET });
});

it('rejects a missing target before appending anything', async () => {
  const { compose, appended, executor } = build();
  await expect(compose.submit({ ...call('order.place', TARGET), target: undefined as never })).rejects.toMatchObject({ code: 'missing-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'e1', accountId: '' } as never))).rejects.toMatchObject({ code: 'missing-target' });
  expect(appended).toEqual([]);
  expect(executor.calls).toHaveLength(0);
});

it('rejects a foreign executor or an account mismatch as foreign-target', async () => {
  const { compose, appended } = build();
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'missing', accountId: 'a1' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'e1', accountId: 'a2' }))).rejects.toMatchObject({ code: 'foreign-target' });
  expect(appended).toEqual([]);
});

it('rejects an unknown action name on either owner', async () => {
  const { compose } = build();
  await expect(compose.submit(call('order.unknown', TARGET))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.submit(call('compose.unknown', { kind: 'compose' }))).rejects.toMatchObject({ code: 'unknown-action' });
});

it('rejects bad admission and a duplicate actionId', async () => {
  const { compose, appended } = build();
  await expect(compose.submit({ ...call('order.place', TARGET, { actionId: 'a' }), admission: 'later' as never })).rejects.toMatchObject({ code: 'bad-admission' });
  await compose.submit(call('order.place', TARGET, { actionId: 'a' }));
  await expect(compose.submit(call('order.place', TARGET, { actionId: 'a' }))).rejects.toMatchObject({ code: 'duplicate' });
  expect(appended).toHaveLength(1);
});

it('claims once, keeps claimed items visible, and drains inject with next-step', async () => {
  const { compose } = build();
  await compose.submit(call('order.place', TARGET, { actionId: 'a' }));
  await compose.submit(call('order.place', TARGET, { actionId: 'b', admission: 'inject' }));

  expect(compose.claim('next-step').map((item) => item.actionId)).toEqual(['a', 'b']);
  expect(compose.claim('next-step')).toEqual([]);
  expect(compose.inbox().map((item) => [item.actionId, item.status])).toEqual([['a', 'claimed'], ['b', 'claimed']]);
});

it('keeps next-turn items out of next-step and claimable by next-turn', async () => {
  const { compose } = build();
  await compose.submit(call('order.place', TARGET, { actionId: 't', admission: 'next-turn' }));
  expect(compose.claim('next-step')).toEqual([]);
  expect(compose.claim('next-turn').map((item) => item.actionId)).toEqual(['t']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-submit.spec.ts`
Expected: FAIL — `submit`/`claim` are not implemented.

- [ ] **Step 3: Implement submit/claim**

Keep `items: InboxItem[]` and `byActionId: Map<string, InboxItem>` in insertion order; `admissionSeq` increments on each accepted submit. Each accepted item is `{ actionId, name, target, actor, admission, args, rationale?, status:'pending', seq: ++admissionSeq, time: now() }`. `action/call` data is `{ actionId, name, actor, admission, target, args, ...(rationale === undefined ? {} : { rationale }) }`. Append **before** inserting; if `append` rejects, the item is not inserted. `claim` filters `status === 'pending'` plus the admission rule, sorts by `seq`, mutates status to `'claimed'`, and returns `[...eligible]`. Compose targets return `[]` from `executorOf` and are dispatched via `runOwn` in Task 5.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-submit.spec.ts`
Expected: PASS — 7 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/tests/compose-submit.spec.ts
git commit -m "feat(executor): validate and queue compose actions"
```

---

### Task 5: runOwn, recordResult, append, and close

**Files:**
- Modify: `packages/core/dsh-invest-executor/src/compose.ts`
- Create: `packages/core/dsh-invest-executor/tests/compose-result.spec.ts`

**Interfaces:**
- Produces:
  - `runOwn(call)` executes a compose-owned action already present in the inbox (pending or claimed). It appends exactly one `action/result`, marks the item settled, and returns `{ status, data? }`. Thrown `execute` errors become `{ status:'rejected', data:{ error: message } }`; no raw error object escapes.
  - `recordResult(actionId, receipt, approval?)` maps `accepted|filled → accepted`, `rejected → rejected`, `unknown → unknown`, appends `action/result` with `{ actionId, status, ...(data), ...(approval) }`, then settles the item. Unknown actionId or an already-settled item throws `unknown-action` and appends nothing.
  - `append(event)` is the single write seam for the loop; after `close()` it throws `closed`.
  - `close()` sets closed first, closes all executors exactly once via one shared promise, and is idempotent.
- `runOwn` rejects `foreign-target` for an executor target, `unknown-action` for an unknown own action or an item not in the inbox, and `closed` after close. `claim` also throws `closed`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createComposeExecutor, type OwnAction } from '../src/compose.ts';
import type { ApprovalStamp, PendingExecutorEvent } from '../src/contract.ts';
import { account, call, fakeExecutor, ownDesc } from './helpers/fixtures.ts';

const TARGET = { kind: 'executor', executorId: 'e1', accountId: 'a1' } as const;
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

it('runs a compose action once, appends one result, and refuses a settled item', async () => {
  const { compose, appended } = build();
  const pause = call('compose.pause', { kind: 'compose' }, { actionId: 'p' });
  await compose.submit(pause);
  await expect(compose.runOwn(pause)).resolves.toEqual({ status: 'accepted', data: { paused: true } });
  expect(appended.filter((event) => event.type === 'action/result')).toHaveLength(1);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'p', status: 'accepted', data: { paused: true } });
  await expect(compose.runOwn(pause)).rejects.toMatchObject({ code: 'unknown-action' });
});

it('turns a thrown own action into a rejected result without leaking the error object', async () => {
  const { compose, appended } = build(async () => { throw new Error('boom'); });
  const pause = call('compose.pause', { kind: 'compose' }, { actionId: 'p' });
  await compose.submit(pause);
  await expect(compose.runOwn(pause)).resolves.toEqual({ status: 'rejected', data: { error: 'boom' } });
  expect(appended.at(-1)?.data).toMatchObject({ status: 'rejected', data: { error: 'boom' } });
});

it('rejects runOwn for an executor target and an unknown own action', async () => {
  const { compose } = build();
  await expect(compose.runOwn(call('order.place', TARGET))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.runOwn(call('compose.unknown', { kind: 'compose' }))).rejects.toMatchObject({ code: 'unknown-action' });
});

it('maps every receipt status and forwards approval as a result field', async () => {
  const { compose, appended } = build();
  await compose.submit(call('order.place', TARGET, { actionId: 'a' }));
  await compose.recordResult('a', { requestId: 'r1', status: 'unknown' });
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'a', status: 'unknown' });

  await compose.submit(call('order.place', TARGET, { actionId: 'b' }));
  await compose.recordResult('b', { requestId: 'r2', status: 'filled', data: { filledQty: 1 } }, APPROVAL);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'b', status: 'accepted', data: { filledQty: 1 }, approval: APPROVAL });
});

it('rejects a receipt for an unknown or settled action without appending', async () => {
  const { compose, appended } = build();
  await expect(compose.recordResult('missing', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  await compose.submit(call('order.place', TARGET, { actionId: 'a' }));
  await compose.recordResult('a', { requestId: 'r', status: 'accepted' });
  const count = appended.length;
  await expect(compose.recordResult('a', { requestId: 'r2', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  expect(appended).toHaveLength(count);
});

it('appends through the single seam and closes every executor once', async () => {
  const { compose, appended, executor } = build();
  await compose.append({ type: 'turn/start', data: { turn: 1 } });
  expect(appended.at(-1)?.type).toBe('turn/start');

  await Promise.all([compose.close(), compose.close()]);
  expect(executor.closed).toBe(1);
  expect(() => compose.claim('next-step')).toThrow('closed');
  await expect(compose.submit(call('order.place', TARGET))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.runOwn(call('compose.pause', { kind: 'compose' }))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.recordResult('a', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.append({ type: 'title/title', data: {} })).rejects.toMatchObject({ code: 'closed' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-result.spec.ts`
Expected: FAIL — `runOwn`/`recordResult`/`close` are not implemented.

- [ ] **Step 3: Implement the runtime half**

`recordResult` finds by `actionId`; if missing or `status === 'settled'` throw `unknown-action`. Append **before** settling so a failed append leaves the item claimed and retryable. `runOwn` checks closed, target kind, own descriptor, inbox item, and status; calls `execute`; catches errors into `{ status:'rejected', data:{ error } }`; then calls `recordResult` with a synthetic receipt `{ requestId: \`own:${actionId}\`, status, data }`. `close` stores `closePromise` and returns it; `claim`/`submit`/`runOwn`/`recordResult`/`append` check `closed` first. `actions()` stays readable after close.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/compose-result.spec.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/compose.ts packages/core/dsh-invest-executor/tests/compose-result.spec.ts
git commit -m "feat(executor): record results and close compose cleanly"
```

---

### Task 6: Provider registry and lifecycle

**Files:**
- Create: `packages/core/dsh-invest-executor/src/registry.ts`
- Create: `packages/core/dsh-invest-executor/tests/registry.spec.ts`
- Modify: `packages/core/dsh-invest-executor/src/index.ts` (export `registry.ts`)

**Interfaces:**
- Produces:
  - `interface ExecutorProviderRegistration { pluginId: string; kind: string; factory: ExecutorFactory }`
  - `class ExecutorRegistryError extends Error { readonly code: 'duplicate' | 'unknown-provider' | 'bad-factory' | 'closed' }`
  - `class ExecutorRegistry { register(registration): () => void; create(executorId: string, pluginId: string, kind: string, mode: ExecutorMode, account: ExecutorAccount): Executor; list(): readonly string[]; close(): Promise<void> }`
- `register` keys `${pluginId}/${kind}`; duplicate throws `duplicate`; disposer removes only the identical registration and is idempotent.
- `create` throws `unknown-provider` when `(pluginId, kind)` is absent, `duplicate` when `executorId` was already created, `bad-factory` when `factory.create` returns an executor with a different `executorId` or a different accountId, and `closed` after `close`.
- `close` closes every created executor once (one shared promise) and makes later `create` throw `closed`; registry disposal does not close already-created executors.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { ExecutorRegistry } from '../src/registry.ts';
import type { ExecutorFactory } from '../src/contract.ts';
import { account, fakeExecutor } from './helpers/fixtures.ts';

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

Use `Map<string, ExecutorProviderRegistration>` and `Map<string, Executor>`; `list()` returns `[...registrations.keys()]`; `create` calls `factory.create({ executorId, mode, account })`, validates `executor.executorId === executorId` and `executor.account.accountId === account.accountId`, then stores it. `close` sets a closed flag before awaiting `Promise.all([...instances.values()].map((executor) => executor.close()))`. Do not import provider packages.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor exec vitest run tests/registry.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/dsh-invest-executor/src/registry.ts packages/core/dsh-invest-executor/src/index.ts packages/core/dsh-invest-executor/tests/registry.spec.ts
git commit -m "feat(executor): add provider registry"
```
