# Executor Session Format Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define the immutable executor-session header, the event envelope, and the 15 first-class event groups as a standalone, dependency-free schema package.

**Architecture:** The package exports pure parsers/validators and TypeScript types. It imports nothing from host, React, or the executor runtime. Event types are a closed registry of 15 groups; approval is a field inside `action/result`, never an `approval/*` group. Unknown event types are rejected unless the envelope is `ignorable: true`.

**Tech Stack:** TypeScript 7, Vitest 3, no runtime dependencies.

**Spec:** `docs/invest/index.html` §08.1/§08.2/§08.3.

## Global Constraints

- Exactly 15 event groups: `session`, `link`, `turn`, `step`, `market`, `action`, `risk`, `venue`, `order`, `fill`, `position`, `account`, `reconcile`, `error`, `title`.
- No `strategy/*`, `approval/*`, `checkpoint/*`, or `protective/*` event group.
- Header is immutable and contains `compose.executors[]`; no title/status/link/secret.
- `seq` is strictly increasing per session; `time` is epoch milliseconds.
- `approval` is an `action/result` field, not a top-level event.
- Unknown first-class types are rejected; `ignorable: true` is only for plugin records.

## Review Focus

- A header with a missing `compose.executors[]` or a secret-bearing field must be rejected, not normalized.
- An unknown `type` without `ignorable` must throw; an unknown `ignorable` record must be accepted and preserved.
- A sequence gap or duplicate `seq` must be rejected by the reader helper.
- `action/call` with a missing or foreign target must be rejected; a compose-level target and an executor-level target are different shapes.
- `order/unknown` must remain open; only `reconcile/resolved` can close it.

---

### Task 1: Header schema

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/header.ts`
- Create: `packages/session/dsh-invest-executor-session-format/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/header.spec.ts`

**Interfaces:**
- Produces:
  - `interface ComposedExecutorRef { executorId: string; pluginId: string; kind: string; mode: 'paper' | 'live'; accountId: string; venue: string; accountRef: string }`
  - `interface ExecutorSessionHeader { type: 'executor-session'; version: 1; executorSessionId: string; createdAt: number; origin: 'agent' | 'human'; compose: { executors: readonly ComposedExecutorRef[] }; risk: { mode: string; limits: Record<string, unknown> } }`
  - `parseExecutorSessionHeader(value: unknown): ExecutorSessionHeader` — throws `SessionFormatError` with `code: 'invalid-header' | 'missing-executors' | 'secret-field'`.
  - `assertHeaderSequence(header: ExecutorSessionHeader): void` — rejects duplicate `executorId`/`accountId`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { parseExecutorSessionHeader } from '../src/header.ts';

const valid = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1762596180000,
  origin: 'agent',
  compose: { executors: [{ executorId: 'exec-perp', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'acc-1', venue: 'binance', accountRef: 'vault:ref' }] },
  risk: { mode: 'human-approval', limits: { maxNotional: 30000 } },
};

it('accepts a header with compose.executors', () => {
  expect(parseExecutorSessionHeader(valid).compose.executors).toHaveLength(1);
});

it('rejects an empty executor set', () => {
  expect(() => parseExecutorSessionHeader({ ...valid, compose: { executors: [] } })).toThrow('missing-executors');
});

it('rejects a secret field', () => {
  expect(() => parseExecutorSessionHeader({ ...valid, apiSecret: 'x' })).toThrow('secret-field');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/header.spec.ts`
Expected: FAIL — module/source does not exist.

- [ ] **Step 3: Implement `header.ts` and export it**

Use a `SessionFormatError extends Error { code }` class. Reject empty executors, duplicate ids, and any top-level key matching `/secret|token|apiKey|password/i`. Reject `executorSessionId`/`accountRef` not strings; do not validate vault contents.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/header.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format
git commit -m "feat(executor): define executor session header"
```

---

### Task 2: Event envelope and 15-group registry

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/events.ts`
- Create: `packages/session/dsh-invest-executor-session-format/src/envelope.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/envelope.spec.ts`

**Interfaces:**
- Produces:
  - `const EXECUTOR_EVENT_TYPES` — exact string list, grouped by the 15 prefixes; includes `session/created`, `link/agent`, `turn/start`, `step/start`, `market/bar`, `action/call`, `risk/assess`, `venue/call`, `order/intent`, `fill/fill`, `position/snapshot`, `account/snapshot`, `reconcile/drift`, `error/error`, `title/title`.
  - `type ExecutorEventType = typeof EXECUTOR_EVENT_TYPES[number]`
  - `interface ExecutorEvent { seq: number; time: number; type: ExecutorEventType | \`plugin:${string}\`; data: unknown; ignorable?: true }`
  - `parseExecutorEvent(value: unknown): ExecutorEvent`
  - `assertEventSequence(events: readonly ExecutorEvent[]): void` — rejects duplicate/non-increasing `seq`.
  - `groupOf(type: ExecutorEventType): string` — prefix before `/`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { EXECUTOR_EVENT_TYPES, groupOf, parseExecutorEvent } from '../src/events.ts';

it('has exactly the 15 first-class groups', () => {
  const groups = new Set(EXECUTOR_EVENT_TYPES.map(groupOf));
  expect([...groups].sort()).toEqual(['account','action','error','fill','link','market','order','position','reconcile','risk','session','step','title','turn','venue']);
});

it('rejects an unknown first-class type', () => {
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'approval/request', data: {} })).toThrow('unknown-event');
});

it('accepts an unknown ignorable plugin record', () => {
  expect(parseExecutorEvent({ seq: 1, time: 1, type: 'plugin:foo', data: {}, ignorable: true }).type).toBe('plugin:foo');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/envelope.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the registry and parser**

Declare the exact list from §08.2 (all sub-events, including `order/reconciled` and `reconcile/assigned`). `parseExecutorEvent` rejects non-integer/negative seq, non-finite time, unknown type unless `ignorable === true`, and unknown top-level keys other than `seq/time/type/data/ignorable`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/envelope.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/events.ts packages/session/dsh-invest-executor-session-format/src/envelope.ts packages/session/dsh-invest-executor-session-format/tests/envelope.spec.ts
git commit -m "feat(executor): define 15-group event envelope"
```

---

### Task 3: Action/order/fill/reconcile payload guards

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/payloads.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/payloads.spec.ts`

**Interfaces:**
- Produces:
  - `ActionTarget` = `{ kind: 'compose' } | { kind: 'executor'; executorId: string; accountId: string }`
  - `assertActionCall(data: unknown): asserts data is { actionId: string; name: string; actor: string; admission: string; target: ActionTarget; args: unknown; rationale?: string }`
  - `assertActionResult(data: unknown): void` — requires `actionId`, `status`, optional `approval` with `outcome/decidedBy/decisionSource/policy/deadline`.
  - `assertOrderEvent(data: unknown): void` — requires `executorId`, `accountId`, `mode`, `clientOrderId`, `status`; `status: 'unknown'` is allowed.
  - `assertReconcileResolved(data: unknown): void` — requires `diff` array and `resolvedBy`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { assertActionCall, assertActionResult } from '../src/payloads.ts';

it('rejects an action without a target', () => {
  expect(() => assertActionCall({ actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', args: {} })).toThrow('target');
});

it('accepts compose and executor targets', () => {
  assertActionCall({ actionId: 'a', name: 'compose.pause', actor: 'human', admission: 'next-step', target: { kind: 'compose' }, args: {} });
  assertActionCall({ actionId: 'b', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'e', accountId: 'a' }, args: {} });
});

it('accepts approval as a result field, not a separate event', () => {
  assertActionResult({ actionId: 'a', status: 'accepted', approval: { outcome: 'approved', decidedBy: 'u', decisionSource: 'human', policy: 'human-approval', deadline: 1 } });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the guards**

Use narrow runtime checks; reject unknown target `kind`, missing executor/account, and approval on a non-`action/result` event. Do not validate venue-specific args; that belongs to the executor contract.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/payloads.ts packages/session/dsh-invest-executor-session-format/tests/payloads.spec.ts
git commit -m "feat(executor): validate action and trade event payloads"
```
