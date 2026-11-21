# Executor Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the only external adapter between agent/UI and ComposeExecutor: `listActions`, `submit`, and the **aggregate** `inbox`.

**Architecture:** `ExecutorBridge` wraps a `ComposeExecutor`; it never imports an executor, provider, session, or loop. `listActions` returns a frozen copy of `compose.actions()` preserving every owner/target variant; `submit` validates the transport shape, calls `compose.submit` exactly once, and maps failures to a stable `BridgeResult`; `inbox` returns a frozen snapshot of `compose.inbox()` — the one aggregate of the compose-level inbox and every executor-owned inbox. The host API layer adapts this interface; the client never calls the core directly.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor` types only, Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §03.5.4/§07.4/§11.2 I9.

**Spec delta:** the spec has been updated for the 2026-11-21 grilling: each Executor owns its inbox, Compose also owns a compose-level inbox, and `compose.inbox()` is the single aggregate read. The Bridge therefore reads the aggregate and never talks to an executor inbox directly.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- Bridge is the only external adapter; it calls only `compose.actions()`, `compose.submit()`, and `compose.inbox()`.
- Bridge holds no action registry, knows no provider, appends no log, and does not auto-select an executor/account.
- Bridge never reads an executor inbox behind Compose's back and never merges inboxes itself: `compose.inbox()` is already the owner/target aggregate (compose first, then executors in header order, each in `seq` order). The Bridge only copies and freezes that list.
- `submit` requires a target. A missing or incomplete target returns `missing-target` **before** calling `compose.submit`; an unknown target kind returns `foreign-target` before calling it.
- `submit` passes the caller's `ActionCall` object through unchanged (same reference); it never adds a target or rewrites args. It never executes anything and never decides which inbox receives the call — Compose routes by `target`.
- `listActions`/`inbox` return new frozen arrays of frozen items on every call; they are snapshots, not live views. `owner` and `target` survive unchanged.
- Bridge never exposes an executor's own `actions()`; only the compose aggregate is visible.
- Errors never escape `submit`: known compose codes map to `BridgeResult`, everything else maps to `rejected` with the fixed message `submit failed` (no provider text in the result).
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Test command for every task: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- A missing target must return `missing-target`, never pick the first executor.
- A target for an unknown/foreign executor must return `foreign-target`; an incomplete executor target must not reach Compose.
- `listActions()` must preserve two `order.place` variants with distinct `actionId`/target and must not dedupe them.
- `inbox()` must show an executor-owned item and a compose-owned item in one list with `owner`/`target` intact; it must not drop, duplicate, or re-sort them.
- A submit to an executor target must grow **that executor's** inbox and leave the compose inbox untouched; a submit to a compose target must do the reverse.
- `inbox()` must return a snapshot: mutating the compose inbox afterwards must not change the prior result.
- A generic thrown error must not leak its message or object into `BridgeResult`.
- A closed compose must return `closed`, not a generic `rejected`.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/bridge.ts` | Transport-neutral adapter; shape validation; frozen snapshots; error mapping | `ActionCall`, `ActionListing`, `ComposeExecutor`, `InboxItem` from `dsh-invest-executor` | `BridgeErrorCode`, `BridgeResult`, `ExecutorBridge`, `createExecutorBridge` |
| `src/index.ts` | Package surface; no logic | `bridge.ts` | re-exports |
| `tests/helpers/fixtures.ts` | Listing/call/inbox fixtures (inbox items carry `owner`) | core types | `listing`, `call`, `inboxItem` |
| `tests/helpers/fake-compose.ts` | Minimal ComposeExecutor double with a compose inbox, per-executor inboxes, and mutable submit behavior | core types | `FakeCompose`, `fakeCompose` |
| `tests/bridge.spec.ts` | `listActions` snapshots, variants, no executor leak | helpers | — |
| `tests/submit.spec.ts` | Target presence/shape, no auto-pick, pass-through identity, target routing, compose code mapping | helpers | — |
| `tests/inbox.spec.ts` | Aggregate snapshot, owner/target preservation, claimed status | helpers | — |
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
- Consumes: `ActionCall`, `ActionListing`, `ComposeExecutor`, `InboxItem`, `ActionTarget` from `dsh-invest-executor`.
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
    { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
    { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' },
  ]);
  expect(actions.map((action) => action.kind)).toEqual(['perp', 'spot']);
});

it('does not add actions the compose did not aggregate', () => {
  const bridge = createExecutorBridge(fakeCompose({ actions: [] }));
  expect(bridge.listActions()).toEqual([]);
});
```

`tests/helpers/fixtures.ts` is created in this step. Inbox items carry the core `owner` field:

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
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
    args: {},
    ...overrides,
  };
}

export function inboxItem(actionId: string, overrides: Partial<InboxItem> = {}): InboxItem {
  const target = overrides.target ?? { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' };
  return {
    actionId,
    name: 'order.place',
    target,
    actor: 'human',
    admission: 'next-step',
    args: {},
    status: 'pending',
    seq: 1,
    time: 1,
    owner: target.kind === 'compose' ? 'compose' : 'executor',
    ...overrides,
  };
}
```

`tests/helpers/fake-compose.ts` models the **owner-separated** inboxes Compose really has: a compose inbox, one inbox per executor, and a `submit` that routes by target and never executes:

```ts
import type {
  ActionCall, ActionListing, ComposeExecutor, Executor, ExecutorReceipt, ExecutorSummary, InboxItem,
} from 'dsh-invest-executor';
import { inboxItem } from './fixtures.ts';

export interface FakeExecutorRef {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode?: 'paper' | 'live';
  readonly pluginId?: string;
  readonly kind?: string;
}

export interface FakeCompose extends ComposeExecutor {
  readonly submits: ActionCall[];
  readonly ownInbox: InboxItem[];
  readonly executorInboxes: Record<string, InboxItem[]>;
  submitError?: unknown;
}

export function fakeCompose(options: {
  actions?: readonly ActionListing[];
  executors?: readonly FakeExecutorRef[];
  ownInbox?: readonly InboxItem[];
  executorInboxes?: Readonly<Record<string, readonly InboxItem[]>>;
  submitError?: unknown;
} = {}): FakeCompose {
  const submits: ActionCall[] = [];
  const ownInbox: InboxItem[] = [...(options.ownInbox ?? [])];
  const executorInboxes: Record<string, InboxItem[]> = {};
  for (const [id, items] of Object.entries(options.executorInboxes ?? {})) executorInboxes[id] = [...items];
  const refs = options.executors ?? [];
  for (const ref of refs) executorInboxes[ref.executorId] ??= [];

  const compose: FakeCompose = {
    ownActions: () => [],
    actions: () => options.actions ?? [],
    executors: (): readonly ExecutorSummary[] => refs.map((ref) => ({
      executorId: ref.executorId,
      pluginId: ref.pluginId ?? 'binance',
      kind: ref.kind ?? 'perp',
      mode: ref.mode ?? 'paper',
      accountId: ref.accountId,
      venue: ref.pluginId ?? 'binance',
      health: 'ok',
    })),
    executorOf: (target) => {
      if (target.kind !== 'executor') return undefined;
      return refs.some((ref) => ref.executorId === target.executorId && ref.accountId === target.accountId)
        ? ({} as Executor)
        : undefined;
    },
    inbox: () => [
      ...ownInbox,
      ...refs.flatMap((ref) => executorInboxes[ref.executorId] ?? []),
    ],
    claim: (admission) => {
      const names = admission === 'next-step' ? ['next-step', 'inject'] : [admission];
      return ownInbox.filter((item) => item.status === 'pending' && names.includes(item.admission));
    },
    submit: async (actionCall) => {
      submits.push(actionCall);
      if (compose.submitError !== undefined) throw compose.submitError;
      if (actionCall.target.kind === 'compose') {
        ownInbox.push(inboxItem(actionCall.actionId, { ...actionCall, name: actionCall.name, owner: 'compose' }));
      } else {
        const id = actionCall.target.executorId;
        (executorInboxes[id] ??= []).push(inboxItem(actionCall.actionId, { ...actionCall, owner: 'executor' }));
      }
      return { actionId: actionCall.actionId, status: 'queued' };
    },
    runOwn: async () => ({ status: 'accepted' }),
    recordResult: async (_actionId: string, _receipt: ExecutorReceipt) => {},
    append: async () => {},
    close: async () => {},
    submits,
    ownInbox,
    executorInboxes,
  };
  if (options.submitError !== undefined) compose.submitError = options.submitError;
  return compose;
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/bridge.spec.ts`
Expected: FAIL — `../src/bridge.ts` cannot be resolved.

- [ ] **Step 3: Implement the bridge contract and listActions**

Add the workspace dependency/test include, then `pnpm install`. `createExecutorBridge` returns an object with the three methods; this task returns `[]` for `inbox()` and a `missing-target` result for `submit()`. Implement the local `freezeListing` helper once and reuse it for inbox items later.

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

### Task 2: Submit validation, target routing, and compose error mapping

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
- The Bridge does not decide the receiving inbox and does not read it back. Compose routes an executor target into that executor's inbox and a compose target into the compose inbox; the Bridge only proves the growth through `compose.inbox()` in the test.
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
  expect(await bridge.submit(call({ target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: '' } as never }))).toMatchObject({ ok: false, code: 'missing-target' });
  expect(compose.submits).toHaveLength(0);
});

it('rejects an unknown target kind without calling compose.submit', async () => {
  const compose = fakeCompose();
  const bridge = createExecutorBridge(compose);
  expect(await bridge.submit(call({ target: { kind: 'host' } as never }))).toEqual({ ok: false, code: 'foreign-target', message: 'target is not routed by this compose' });
  expect(compose.submits).toHaveLength(0);
});

it('passes a valid call through unchanged and returns the queued result', async () => {
  const compose = fakeCompose({ executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }] });
  const bridge = createExecutorBridge(compose);
  const action = call();
  const before = structuredClone(action);
  await expect(bridge.submit(action)).resolves.toEqual({ ok: true, actionId: 'a1', status: 'queued' });
  expect(action).toEqual(before);
  expect(compose.submits[0]).toBe(action);
});

it('grows only the executor inbox for an executor target', async () => {
  const compose = fakeCompose({ executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }] });
  const bridge = createExecutorBridge(compose);
  await bridge.submit(call({ actionId: 'a' }));
  expect(compose.executorInboxes.e1).toHaveLength(1);
  expect(compose.executorInboxes.e1![0]).toMatchObject({
    actionId: 'a', owner: 'executor', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
  });
  expect(compose.ownInbox).toEqual([]);
  expect(bridge.inbox().map((entry) => [entry.actionId, entry.owner])).toEqual([['a', 'executor']]);
});

it('grows only the compose inbox for a compose target', async () => {
  const compose = fakeCompose({ executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }] });
  const bridge = createExecutorBridge(compose);
  await bridge.submit(call({ actionId: 'p', name: 'compose.pause', target: { kind: 'compose' } }));
  expect(compose.ownInbox).toHaveLength(1);
  expect(compose.ownInbox[0]).toMatchObject({ actionId: 'p', owner: 'compose', target: { kind: 'compose' } });
  expect(compose.executorInboxes.e1).toEqual([]);
  expect(bridge.inbox().map((entry) => [entry.actionId, entry.owner])).toEqual([['p', 'compose']]);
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
    const compose = fakeCompose({
      executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }],
      submitError: Object.assign(new Error('internal detail'), { code: composeCode }),
    });
    const bridge = createExecutorBridge(compose);
    const result = await bridge.submit(call());
    expect(result).toMatchObject({ ok: false, code: bridgeCode });
    expect(JSON.stringify(result)).not.toContain('internal detail');
    expect(compose.submits).toHaveLength(1);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: FAIL — `submit` still returns a placeholder.

- [ ] **Step 3: Implement validation and mapping**

Implement `isComposeErrorCode` as a `Set<string>` membership check on `typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'string'`. `bridgeMessage` returns the fixed table text; never use the thrown `message`. Do not read `call.name`, `call.args`, or `call.admission` — Compose owns those rules. Do not inspect or merge `compose.inbox()` in `submit`; the routing proof lives in the test.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/submit.spec.ts`
Expected: PASS — 7 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/tests/submit.spec.ts
git commit -m "feat(executor): validate bridge targets and map errors"
```

---

### Task 3: Aggregate inbox snapshots and owner boundaries

**Files:**
- Modify: `packages/api/dsh-invest-executor-bridge/src/bridge.ts`
- Create: `packages/api/dsh-invest-executor-bridge/tests/inbox.spec.ts`

**Interfaces:**
- Produces `inbox()`:
  - `compose.inbox()` is read once per call. That call is already the aggregate of the compose inbox and every executor inbox, by owner/target; the Bridge does not re-aggregate.
  - Returns `Object.freeze(items.map((item) => Object.freeze({ ...item, target: Object.freeze({ ...item.target }) })))`.
  - `pending` and `claimed` both survive; a later mutation of the compose array/items does not change an earlier snapshot.
- Bridge never filters by executor or by owner; filtering belongs to the UI. It never adds an item and never maps status. `owner`/`target` pass through unchanged.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createExecutorBridge } from '../src/bridge.ts';
import { fakeCompose } from './helpers/fake-compose.ts';
import { inboxItem } from './helpers/fixtures.ts';

it('returns a frozen snapshot with pending and claimed items across owners', () => {
  const compose = fakeCompose({
    executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }],
    ownInbox: [inboxItem('a', { owner: 'compose', target: { kind: 'compose' }, name: 'compose.pause' })],
    executorInboxes: { e1: [inboxItem('b', { status: 'claimed' })] },
  });
  const bridge = createExecutorBridge(compose);
  const snapshot = bridge.inbox();
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!)).toBe(true);
  expect(Object.isFrozen(snapshot[0]!.target)).toBe(true);
  expect(snapshot.map((item) => [item.actionId, item.status])).toEqual([['a', 'pending'], ['b', 'claimed']]);
});

it('does not follow later mutations of the compose inbox', () => {
  const compose = fakeCompose({ ownInbox: [inboxItem('a')] });
  const bridge = createExecutorBridge(compose);
  const first = bridge.inbox();
  compose.ownInbox.push(inboxItem('b'));
  compose.ownInbox[0] = { ...inboxItem('a'), status: 'claimed' };
  expect(first).toHaveLength(1);
  expect(first[0]?.status).toBe('pending');
  expect(bridge.inbox()).toHaveLength(2);
});

it('keeps the owner, target, and admission untouched across owners', () => {
  const bridge = createExecutorBridge(fakeCompose({
    executors: [{ executorId: 'paper:binance:usdm', accountId: 'a1' }],
    ownInbox: [inboxItem('p', { owner: 'compose', target: { kind: 'compose' }, name: 'compose.pause', admission: 'next-turn' })],
    executorInboxes: { e1: [inboxItem('a')] },
  }));
  expect(bridge.inbox().map((item) => [item.actionId, item.owner, item.target.kind, item.admission])).toEqual([
    ['p', 'compose', 'compose', 'next-turn'],
    ['a', 'executor', 'executor', 'next-step'],
  ]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/inbox.spec.ts`
Expected: FAIL — `inbox()` returns a placeholder.

- [ ] **Step 3: Implement `inbox()`**

Reuse the freeze helpers from Task 1. Do not cache the snapshot; every call reads `compose.inbox()` once and copies. Do not union with `compose.actions()`, do not fetch an executor's inbox, and do not sort.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-bridge exec vitest run tests/inbox.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-bridge/src/bridge.ts packages/api/dsh-invest-executor-bridge/tests/inbox.spec.ts
git commit -m "feat(executor): snapshot the aggregate compose inbox"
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

---

## Cross-plan Dependencies (this plan does not modify them)

| Plan | Requirement |
|---|---|
| 00 workspace | The bridge skeleton exists and its `package.json` gains `dsh-invest-executor` as a `dependencies` entry. |
| 07 core-executor | `ComposeExecutor.inbox()` is the aggregate read (compose first, then executors in header order); `submit` routes a compose target into the compose inbox and an executor target into that executor's inbox and never executes. `InboxItem` carries `owner`. |
| 08 core-executor-loop | Drives `executor.pumpOne(authorize)` inside the clock turn; the Bridge never pumps. The aggregate shrinks only when a pump settles an item. |
| 10 api | Consumes `ExecutorBridge`; its `InboxView` reads the projection snapshot, so it does not need `owner` from the Bridge. If the API ever renders the runtime aggregate, it must pass `owner` through instead of re-deriving it. |
| 14 wiring | Builds one Bridge per session over `service.composeOf(id)`; never over a second Compose instance and never over an executor. |

## Out of Scope

- Deciding which inbox receives a call (Compose routes by target), claiming, pumping, or executing.
- Merging projection rows with runtime inbox rows; the API/view layer owns projection reads.
- UI filtering by owner/target.
