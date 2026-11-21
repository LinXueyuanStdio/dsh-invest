# Executor Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the only external adapter between agent/UI and ComposeExecutor: `listActions`, `submit`, and `inbox`.

**Architecture:** `ExecutorBridge` wraps a `ComposeExecutor`; it never imports an executor, provider, session, or loop. `listActions` returns a frozen copy of `compose.actions()` preserving every owner/target variant; `submit` validates the transport shape, calls `compose.submit` exactly once, and maps failures to a stable `BridgeResult`; `inbox` returns a frozen snapshot of `compose.inbox()`. The host API layer adapts this interface; the client never calls the core directly.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor` types only, Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §03.5.4/§07.4/§11.2 I9.

## Global Constraints

- Bridge is the only external adapter; it calls only `compose.actions()`, `compose.submit()`, and `compose.inbox()`.
- Bridge holds no action registry, knows no provider, appends no log, and does not auto-select an executor/account.
- `submit` requires a target. A missing or incomplete target returns `missing-target` **before** calling `compose.submit`; an unknown target kind returns `foreign-target` before calling it.
- `submit` passes the caller's `ActionCall` object through unchanged (same reference); it never adds a target or rewrites args.
- `listActions`/`inbox` return new frozen arrays of frozen items on every call; they are snapshots, not live views.
- Bridge never exposes an executor's own `actions()`; only the compose aggregate is visible.
- Errors never escape `submit`: known compose codes map to `BridgeResult`, everything else maps to `rejected` with the fixed message `submit failed` (no provider text in the result).
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- A missing target must return `missing-target`, never pick the first executor.
- A target for an unknown/foreign executor must return `foreign-target`; an incomplete executor target must not reach Compose.
- `listActions()` must preserve two `order.place` variants with distinct `actionId`/target and must not dedupe them.
- `inbox()` must return a snapshot: mutating the compose inbox afterwards must not change the prior result.
- A generic thrown error must not leak its message or object into `BridgeResult`.
- A closed compose must return `closed`, not a generic `rejected`.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/bridge.ts` | Transport-neutral adapter; shape validation; frozen snapshots; error mapping | `ActionCall`, `ActionListing`, `ComposeExecutor`, `InboxItem` from `dsh-invest-executor` | `BridgeErrorCode`, `BridgeResult`, `ExecutorBridge`, `createExecutorBridge` |
| `src/index.ts` | Package surface; no logic | `bridge.ts` | re-exports |
| `tests/helpers/fixtures.ts` | Listing/call/inbox fixtures | core types | `listing`, `call`, `inboxItem` |
| `tests/helpers/fake-compose.ts` | Minimal ComposeExecutor double with mutable submit behavior | core types | `FakeCompose`, `fakeCompose` |
| `tests/bridge.spec.ts` | `listActions` snapshots, variants, no executor leak | helpers | — |
| `tests/submit.spec.ts` | Target presence/shape, no auto-pick, pass-through identity, compose code mapping | helpers | — |
| `tests/inbox.spec.ts` | Frozen snapshot, claimed status, target preservation | helpers | — |
| `tests/errors.spec.ts` | Generic error redaction, `closed`, duplicate, unknown code | helpers | — |
| `package.json` / `tsconfig.tests.json` | Workspace dependency (`dsh-invest-executor`) and test-project inclusion (plan 00 owns the two tsconfigs) | — | — |

**`BridgeResult` mapping (stable messages)**

| Condition | `code` | `message` |
|---|---|---|
| `target` absent, `null`, or executor target without non-empty ids | `missing-target` | `target is required` |
| target kind is neither `compose` nor `executor` | `foreign-target` | `target is not routed by this compose` |
| compose error `foreign-target` | `foreign-target` | `target is not routed by this compose` |
| compose error `unknown-action` | `unknown-action` | `action is not in compose.actions()` |
| compose error `bad-admission` | `bad-admission` | `admission is not allowed` |
| compose error `closed` | `closed` | `compose is closed` |
| compose error `duplicate`, `bad-owner`, `invalid-composition` | `rejected` | `submit failed` |
| any other thrown value | `rejected` | `submit failed` |

---

**Cross-package imports:** `dsh-invest-executor-api` imports `ExecutorBridge`, `BridgeResult`, and `createExecutorBridge` from this package; this package imports type-only names from `dsh-invest-executor` and never a provider, session, loop, or API package.


### Task 1: Bridge contract, listActions, and variant preservation

**Files:**
- Create: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/src/index.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/helpers/fixtures.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/helpers/fake-compose.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/bridge.spec.ts`
- Modify: `packages/api/dsh-invest-executor-bridge/package.json` (add `dependencies."dsh-invest-executor": "workspace:*"`)
- Modify: `packages/api/dsh-invest-executor-bridge/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ActionCall`, `ActionListing`, `ComposeExecutor`, `InboxItem` from `dsh-invest-executor`.
- Produces:
  - `type BridgeErrorCode = 'missing-target' | 'foreign-target' | 'unknown-action' | 'bad-admission' | 'rejected' | 'closed'`
  - `type BridgeResult = { ok: true; actionId: string; status: 'queued' } | { ok: false; code: BridgeErrorCode; message: string }`
  - `interface ExecutorBridge { listActions(): readonly ActionListing[]; submit(call: ActionCall): Promise<BridgeResult>; inbox(): readonly InboxItem[] }`
  - `createExecutorBridge(compose: ComposeExecutor): ExecutorBridge`
- `listActions()` returns `Object.freeze(compose.actions().map(freezeListing))`, where `freezeListing` freezes the listing and its `target`. Every call returns a new array. Ordering is exactly `compose.actions()` order; no dedupe.
- Bridge does not call `compose.executors()`, `executorOf()`, or any executor method.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorBridge } from '../src/bridge.ts';
import { fakeCompose } from './helpers/fake-compose.ts';
import { listing } from './helpers/fixtures.ts';

it('lists the compose union and returns frozen snapshots', () => {
  const bridge = createExecutorBridge(fakeCompose({ actions: [listing('order.place', 'e1', 'a1')] }));
  const actions = bridge.listActions();
  expect(actions).toHaveLength(1);
  expect(Object.isFrozen(actions)).toBe(true);
  expect(Object.isFrozen(actions[0]!)).toBe(true);
  expect(Object.isFrozen(actions[0]!.target)).toBe(true);
  expect(bridge.listActions()).not.toBe(actions);
});

it('preserves two order.place variants instead of flattening them', () => {
  const bridge = createExecutorBridge(fakeCompose({
    actions: [
      listing('order.place', 'e1', 'a1', { kind: 'perp', mode: 'paper' }),
      listing('order.place', 'e2', 'a2', { kind: 'spot', mode: 'live' }),
    ],
  }));
  const actions = bridge.listActions();
  expect(actions).toHaveLength(2);
  expect(actions.map((action) => action.actionId)).toEqual(['executor:order.place:e1:a1', 'executor:order.place:e2:a2']);
  expect(actions.map((action) => action.target)).toEqual([
    { kind: 'executor', executorId: 'e1', accountId: 'a1' },
    { kind: 'executor', executorId: 'e2', accountId: 'a2' },
  ]);
  expect(actions.map((action) => action.kind)).toEqual(['perp', 'spot']);
});

it('does not add actions the compose did not aggregate', () => {
  const bridge = createExecutorBridge(fakeCompose({ actions: [] }));
  expect(bridge.listActions()).toEqual([]);
});
```

`tests/helpers/fixtures.ts` is created in this step:

```ts
import type { ActionCall, ActionListing, InboxItem } from 'dsh-invest-executor';

export function listing(name: string, executorId: string, accountId = 'a1', overrides: Partial<ActionListing> = {}): ActionListing {
  return {
    actionId: `executor:${name}:${executorId}:${accountId}`,
    name,
    owner: 'executor',
    inputSchema: {},
    riskClass: 'write',
    available: true,
    target: { kind: 'executor', executorId, accountId },
    executorId,
    accountId,
    kind: 'perp',
    mode: 'paper',
    ...overrides,
  };
}

export function call(overrides: Partial<ActionCall> = {}): ActionCall {
  return {
    actionId: 'a1',
    name: 'order.place',
    actor: 'human',
    admission: 'next-step',
    target: { kind: 'executor', executorId: 'e1', accountId: 'a1' },
    args: {},
    ...overrides,
  };
}

export function inboxItem(actionId: string, overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    actionId,
    name: 'order.place',
    target: { kind: 'executor', executorId: 'e1', accountId: 'a1' },
    actor: 'human',
    admission: 'next-step',
    args: {},
    status: 'pending',
    seq: 1,
    time: 1,
    ...overrides,
  };
}
```

`tests/helpers/fake-compose.ts` is created in this step:

```ts
import type { ActionCall, ActionListing, ComposeExecutor, Executor, ExecutorReceipt, ExecutorSummary, InboxItem } from 'dsh-invest-executor';

export interface FakeCompose extends ComposeExecutor {
  readonly submits: ActionCall[];
  inboxItems: InboxItem[];
  submitError?: unknown;
}

export function fakeCompose(options: { actions?: readonly ActionListing[]; inbox?: InboxItem[]; submitError?: unknown } = {}): FakeCompose {
  const submits: ActionCall[] = [];
  const compose: FakeCompose = {
    ownActions: () => [],
    actions: () => options.actions ?? [],
    executors: (): readonly ExecutorSummary[] => [],
    executorOf: (_target): Executor | undefined => undefined,
    inbox: () => compose.inboxItems,
    claim: () => [],
    submit: async (call) => {
      submits.push(call);
      if (compose.submitError !== undefined) throw compose.submitError;
      return { actionId: call.actionId, status: 'queued' };
    },
    runOwn: async () => ({ status: 'accepted' }),
    recordResult: async (_actionId: string, _receipt: ExecutorReceipt) => {},
    append: async () => {},
    close: async () => {},
    submits,
    inboxItems: options.inbox ?? [],
  };
  if (options.submitError !== undefined) compose.submitError = options.submitError;
  return compose;
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/bridge.spec.ts`
Expected: FAIL — `../src/bridge.ts` cannot be resolved.

- [ ] **Step 3: Implement the bridge contract and listActions**

Add the workspace dependency/test include, then `pnpm install`. `createExecutorBridge` returns an object with the three methods; Task 2–4 add `submit`/`inbox` behavior, so this task can return `[]` for `inbox()` and a `missing-target` result for `submit()`. Implement the local `freezeListing` helper once and reuse it for inbox items later.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/bridge.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-bridge run typecheck`
Expected: PASS.

```bash
git add packages/api/dsh-invest-executor-bridge
git commit -m "feat(executor): add external action bridge"
```

---

### Task 2: Submit validation and compose error mapping

**Files:**
- Modify: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/submit.spec.ts`

**Interfaces:**
- Produces `submit`:
  1. Read `target` with real property presence (`call !== null && typeof call === 'object' && 'target' in call && call.target !== undefined && call.target !== null`).
  2. Missing target or executor target with empty/missing `executorId`/`accountId` → `{ ok:false, code:'missing-target', message:'target is required' }`, without calling Compose.
  3. Target kind other than `compose`/`executor` → `{ ok:false, code:'foreign-target', message:'target is not routed by this compose' }`, without calling Compose.
  4. Otherwise `await compose.submit(call)` with the same object reference; success → `{ ok:true, actionId: result.actionId, status:'queued' }`.
  5. A thrown value whose string `code` is a known compose code maps through the table in File Structure; any other thrown value → `{ ok:false, code:'rejected', message:'submit failed' }`.
- `isComposeErrorCode(value): value is 'missing-target'|'foreign-target'|'unknown-action'|'bad-admission'|'closed'|'duplicate'|'bad-owner'|'invalid-composition'` is structural (no `instanceof`, no core value import).

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorBridge } from '../src/bridge.ts';
import { fakeCompose } from './helpers/fake-compose.ts';
import { call } from './helpers/fixtures.ts';

it('rejects a missing target without calling compose.submit', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  expect(await bridge.submit({ ...call(), target: undefined as never })).toEqual({ ok: false, code: 'missing-target', message: 'target is required' });
  expect(await bridge.submit({ ...call(), target: null as never })).toMatchObject({ ok: false, code: 'missing-target' });
  expect(compose.submits).toHaveLength(0);
});

it('rejects an incomplete executor target without calling compose.submit', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  expect(await bridge.submit(call({ target: { kind: 'executor', executorId: '', accountId: 'a1' } as never }))).toMatchObject({ ok: false, code: 'missing-target' });
  expect(await bridge.submit(call({ target: { kind: 'executor', executorId: 'e1', accountId: '' } as never }))).toMatchObject({ ok: false, code: 'missing-target' });
  expect(compose.submits).toHaveLength(0);
});

it('rejects an unknown target kind without calling compose.submit', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  expect(await bridge.submit(call({ target: { kind: 'host' } as never }))).toEqual({ ok: false, code: 'foreign-target', message: 'target is not routed by this compose' });
  expect(compose.submits).toHaveLength(0);
});

it('passes a valid call through unchanged and returns the queued result', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  const action = call();
  const before = structuredClone(action);
  await expect(bridge.submit(action)).resolves.toEqual({ ok: true, actionId: 'a1', status: 'queued' });
  expect(action).toEqual(before);
  expect(compose.submits[0]).toBe(action);
});

it('maps compose rejection codes to stable bridge codes', async () => {
  const cases = [
    ['foreign-target', 'foreign-target'],
    ['unknown-action', 'unknown-action'],
    ['bad-admission', 'bad-admission'],
    ['closed', 'closed'],
    ['duplicate', 'rejected'],
    ['bad-owner', 'rejected'],
    ['invalid-composition', 'rejected'],
  ] as const;
  for (const [composeCode, bridgeCode] of cases) {
    const compose = fakeCompose({ submitError: Object.assign(new Error('internal detail'), { code: composeCode }) });
    const bridge = createExecutorBridge(compose);
    const result = await bridge.submit(call());
    expect(result).toMatchObject({ ok: false, code: bridgeCode });
    expect(result).not.toHaveProperty('internal detail');
    expect(compose.submits).toHaveLength(1);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: FAIL — `submit` still returns a placeholder.

- [ ] **Step 3: Implement validation and mapping**

Implement `isComposeErrorCode` as a `Set<string>` membership check on `typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'string'`. `bridgeMessage` returns the fixed table text; never use the thrown `message`. Do not read `call.name`, `call.args`, or `call.admission` — Compose owns those rules.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/tests/submit.spec.ts
git commit -m "feat(executor): validate bridge targets and map errors"
```

---

### Task 3: Inbox snapshots and variant boundaries

**Files:**
- Modify: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/inbox.spec.ts`

**Interfaces:**
- Produces `inbox()`:
  - `compose.inbox()` is read once per call.
  - Returns `Object.freeze(items.map((item) => Object.freeze({ ...item, target: Object.freeze({ ...item.target }) })))`.
  - `pending` and `claimed` both survive; a later mutation of the compose array/items does not change an earlier snapshot.
- Bridge never filters by executor; filtering belongs to the UI. It never adds an item and never maps status.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorBridge } from '../src/bridge.ts';
import { fakeCompose } from './helpers/fake-compose.ts';
import { inboxItem } from './helpers/fixtures.ts';

it('returns a frozen snapshot with pending and claimed items', () => {
  const compose = fakeCompose({ inbox: [inboxItem('a'), inboxItem('b', { status: 'claimed' })] });
  const bridge = createExecutorBridge(compose);
  const snapshot = bridge.inbox();
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!.target)).toBe(true);
  expect(snapshot.map((item) => [item.actionId, item.status])).toEqual([['a', 'pending'], ['b', 'claimed']]);
});

it('does not follow later mutations of the compose inbox', () => {
  const compose = fakeCompose({ inbox: [inboxItem('a')] });
  const bridge = createExecutorBridge(compose);
  const first = bridge.inbox();
  compose.inboxItems.push(inboxItem('b'));
  compose.inboxItems[0] = { ...inboxItem('a'), status: 'claimed' };
  expect(first).toHaveLength(1);
  expect(first[0]?.status).toBe('pending');
  expect(bridge.inbox()).toHaveLength(2);
});

it('keeps the target and admission untouched', () => {
  const bridge = createExecutorBridge(fakeCompose({
    inbox: [inboxItem('a', { admission: 'next-turn', target: { kind: 'compose' }, name: 'compose.pause' })],
  }));
  expect(bridge.inbox()[0]).toMatchObject({ actionId: 'a', admission: 'next-turn', name: 'compose.pause', target: { kind: 'compose' } });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/inbox.spec.ts`
Expected: FAIL — `inbox()` returns a placeholder.

- [ ] **Step 3: Implement `inbox()`**

Reuse the freeze helpers from Task 1. Do not cache the snapshot; every call reads `compose.inbox()` once and copies. Do not union with `compose.actions()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/inbox.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/tests/inbox.spec.ts
git commit -m "feat(executor): snapshot the compose inbox"
```

---

### Task 4: Generic failure redaction and package surface

**Files:**
- Modify: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/src/index.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/errors.spec.ts`

**Interfaces:**
- Produces:
  - A thrown `Error('secret token=abc')` → `{ ok:false, code:'rejected', message:'submit failed' }`; the serialized result contains neither `secret` nor the original message.
  - A thrown object with an unknown `code` (`ENOENT`, `TIMEOUT`, …) → `rejected`/`submit failed`.
  - A thrown compose code `closed` → `{ ok:false, code:'closed', message:'compose is closed' }`.
  - `submit` never rejects; it always resolves a `BridgeResult`.
- `src/index.ts` re-exports `BridgeErrorCode`, `BridgeResult`, `ExecutorBridge`, `createExecutorBridge`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import * as bridgeModule from '../src/index.ts';
import { createExecutorBridge } from '../src/bridge.ts';
import { fakeCompose } from './helpers/fake-compose.ts';
import { call } from './helpers/fixtures.ts';

it('redacts a generic thrown error', async () => {
  const bridge = createExecutorBridge(fakeCompose({ submitError: new Error('secret token=abc') }));
  const result = await bridge.submit(call());
  expect(result).toEqual({ ok: false, code: 'rejected', message: 'submit failed' });
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(JSON.stringify(result)).not.toContain('token');
});

it('redacts an unknown error code', async () => {
  const bridge = createExecutorBridge(fakeCompose({ submitError: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }));
  expect(await bridge.submit(call())).toEqual({ ok: false, code: 'rejected', message: 'submit failed' });
});

it('reports a closed compose distinctly and never rejects', async () => {
  const bridge = createExecutorBridge(fakeCompose({ submitError: Object.assign(new Error('writer closed'), { code: 'closed' }) }));
  await expect(bridge.submit(call())).resolves.toEqual({ ok: false, code: 'closed', message: 'compose is closed' });
});

it('maps a duplicate action to rejected, not closed', async () => {
  const bridge = createExecutorBridge(fakeCompose({ submitError: Object.assign(new Error('duplicate'), { code: 'duplicate' }) }));
  expect(await bridge.submit(call())).toEqual({ ok: false, code: 'rejected', message: 'submit failed' });
});

it('exports the bridge surface', () => {
  expect(bridgeModule.createExecutorBridge).toBeTypeOf('function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/errors.spec.ts`
Expected: FAIL — `/src/index.ts` is empty and generic errors are not redacted.

- [ ] **Step 3: Implement redaction and exports**

Wrap the `compose.submit` call in `try/catch`; map only known codes; return `bridgeMessage(code)`; the catch must not stringify the error. `src/index.ts` exports `bridge.ts` with `export type` for types.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/errors.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/src/index.ts packages/api/dsh-invest-executor-bridge/tests/errors.spec.ts
git commit -m "feat(executor): redact bridge submit failures"
```
