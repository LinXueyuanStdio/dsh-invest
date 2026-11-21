# Executor Session Format Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define the immutable executor-session header, the event envelope, the 15 first-class event groups and their payload guards as a standalone, dependency-free schema package.

**Architecture:** The package exports pure parsers, validators and TypeScript types. It imports nothing from the host, React, Node built-ins, or the executor runtime. Event types are a closed registry of 15 groups; approval is a field inside `action/result`, never an `approval/*` group. Unknown first-class types are rejected unless the envelope is a `plugin:` record marked `ignorable: true`. The reader-side payload guards are available to writers; the JSONL reader (plan 03) validates the envelope and `seq` only, so a stricter guard can never make a historical log unreadable.

**Tech Stack:** TypeScript 7.0.2, Vitest 3.2.4, no runtime or dev dependencies beyond Node types.

**Spec:** `docs/invest/index.html` §08.1 / §08.2 / §08.3 / §07.1.

## Global Constraints

- Exactly 15 event groups: `session`, `link`, `turn`, `step`, `market`, `action`, `risk`, `venue`, `order`, `fill`, `position`, `account`, `reconcile`, `error`, `title`.
- No `strategy/*`, `approval/*`, `checkpoint/*`, `protective/*` or `execution/*` event group.
- The header is immutable and contains `compose.executors[]`; it never contains title, status, link, or secret material.
- `seq` is 1-based, strictly increasing by exactly 1 per session; `time` is an integer epoch millisecond value.
- `approval` is an `action/result` field, not a top-level event.
- Unknown first-class types are rejected; `ignorable: true` exists only on `plugin:${string}` records.
- Every error message starts with its code (`invalid-header: ...`, `unknown-event: ...`) so `toThrow('code')` is stable.
- Payloads are lossless JSON: no `undefined`, functions, symbols, bigints, non-finite numbers, class instances, sparse arrays, or cycles.
- The package has no `dependencies` and no `peerDependencies`; it must remain importable from Node and the browser.

## Review Focus

- A header missing `compose.executors[]` or carrying a secret-bearing key must be rejected, not normalized.
- An unknown `type` without `ignorable` must throw `unknown-event`; an unknown `plugin:` record must be accepted and preserved.
- A `seq` gap, duplicate, or a first event that is not `seq: 1` must be rejected by `assertEventSequence`.
- `action/call` with a missing, `host`-kind, or executor target lacking `accountId` must be rejected; compose and executor targets are different shapes.
- `order/unknown` must remain representable; only `order/reconciled` closes it, and the guard must not invent a `done` status.
- A payload guard must never accept non-lossless `data`; a `Date`, `NaN`, or cyclic object must throw.

---

## File Structure

| Path | Create / Modify | Responsibility | Public exports |
|---|---|---|---|
| `.../src/errors.ts` | create | One error class and the closed code set | `SessionFormatError`, `SessionFormatErrorCode` |
| `.../src/json.ts` | create | Lossless-JSON assertion and detached clone | `assertLosslessJson`, `cloneLosslessJson` |
| `.../src/header.ts` | create | Header types, parser, cross-entry invariants | `ComposedExecutorRef`, `ExecutorSessionHeader`, `parseExecutorSessionHeader`, `assertHeaderSequence` |
| `.../src/events.ts` | create | Closed 15-group registry | `EXECUTOR_EVENT_TYPES`, `EXECUTOR_EVENT_GROUPS`, `ExecutorEventType`, `ExecutorEventGroup`, `groupOf`, `isExecutorEventType` |
| `.../src/envelope.ts` | create | Event envelope parser and sequence check | `PluginRecordType`, `ExecutorEvent`, `parseExecutorEvent`, `assertEventSequence` |
| `.../src/payloads.ts` | create | Action, order, fill, reconcile payload guards | `ActionTarget`, `ExecutorActionCall`, `ExecutorActionResult`, `ExecutorApproval`, `ExecutorOrderEvent`, `ExecutorFillEvent`, `assertActionCall`, `assertActionResult`, `assertOrderEvent`, `assertFillEvent`, `assertReconcileResolved` |
| `.../src/payloads-market.ts` | create | Market, venue, risk, error, title, session/link/turn/step/position/account guards | the `assert*` functions listed in Task 5 |
| `.../src/dispatch.ts` | create | Route one parsed event to its payload guard | `assertExecutorEventData` |
| `.../src/index.ts` | modify (replace placeholder) | The package's only public entry | re-exports every symbol above |
| `.../tests/smoke.spec.ts` | delete (Task 1) | Plan 00 placeholder; the real suites replace it | — |
| `.../tests/json-error.spec.ts` | create | Task 1 tests | — |
| `.../tests/header.spec.ts` | create | Task 2 tests | — |
| `.../tests/envelope.spec.ts` | create | Task 3 tests | — |
| `.../tests/payloads.spec.ts` | create | Task 4 tests | — |
| `.../tests/payloads-market.spec.ts` | create | Task 5 guard tests | — |
| `.../tests/public-surface.spec.ts` | create | Task 5 end-to-end parse of a small log | — |

Dependency direction: `format` imports nothing. `header.ts`, `envelope.ts`, `payloads*.ts` and `dispatch.ts` import `errors.ts` and `json.ts` only; `index.ts` is the sole re-export surface. Later plans import this package by name (`dsh-invest-executor-session-format`) and must not deep-import `src/*`.

---

### Task 1: Error vocabulary and lossless JSON

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/errors.ts`
- Create: `packages/session/dsh-invest-executor-session-format/src/json.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/json-error.spec.ts`
- Delete: `packages/session/dsh-invest-executor-session-format/tests/smoke.spec.ts` (plan 00 placeholder)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type SessionFormatErrorCode = 'invalid-header' | 'missing-executors' | 'secret-field' | 'invalid-event' | 'unknown-event' | 'sequence'`
  - `class SessionFormatError extends Error { readonly code: SessionFormatErrorCode; constructor(code, detail: string, options?: { cause?: unknown }) }`
  - `assertLosslessJson(value: unknown, code?: SessionFormatErrorCode, path?: string): void`
  - `cloneLosslessJson<T>(value: T): T`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { SessionFormatError } from '../src/errors.ts';
import { assertLosslessJson, cloneLosslessJson } from '../src/json.ts';

test('clones lossless JSON without sharing references', () => {
  const input = { a: [1, 'x', null, true], b: { c: 2 } };
  const copy = cloneLosslessJson(input);
  expect(copy).toEqual(input);
  expect(copy).not.toBe(input);
  copy.b.c = 3;
  expect(input.b.c).toBe(2);
});

test('rejects values JSON cannot round-trip', () => {
  expect(() => assertLosslessJson({ a: undefined })).toThrow('invalid-event');
  expect(() => assertLosslessJson({ a: Number.NaN })).toThrow('invalid-event');
  expect(() => assertLosslessJson({ a: Number.POSITIVE_INFINITY })).toThrow('invalid-event');
  expect(() => assertLosslessJson({ a: 1n })).toThrow('invalid-event');
  expect(() => assertLosslessJson({ a: () => 1 })).toThrow('invalid-event');
  expect(() => assertLosslessJson(new Date(0))).toThrow('invalid-event');
  const sparse = [1, , 3];
  expect(() => assertLosslessJson(sparse)).toThrow('invalid-event');
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  expect(() => assertLosslessJson(cyclic)).toThrow('invalid-event');
});

test('uses the caller code and a path in the message', () => {
  expect(() => assertLosslessJson({ a: undefined }, 'invalid-header', '$.risk')).toThrow(
    'invalid-header: $.risk.a',
  );
});

test('carries a stable error code', () => {
  const error = new SessionFormatError('invalid-header', 'bad');
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('SessionFormatError');
  expect(error.code).toBe('invalid-header');
  expect(error.message).toBe('invalid-header: bad');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/json-error.spec.ts`

Expected: FAIL — `Failed to resolve import "../src/errors.ts"`.

- [ ] **Step 3: Implement `errors.ts` and `json.ts`**

`SessionFormatError` sets `this.name = 'SessionFormatError'`, `this.code = code`, `super(\`${code}: ${detail}\`, options)` and declares `override readonly code`.

`assertLosslessJson` walks the value with `path` (`$` root, `$.key`, `$[0]`), a `WeakSet` for cycle detection, and rejects with `new SessionFormatError(code, \`${path}${suffix}\`)`:

- `null`, booleans, strings: accept.
- numbers: accept only `Number.isFinite(value)`.
- arrays: reject holes (`!(index in value)`); recurse with `$[i]`.
- objects: accept only when `Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null`; recurse over `Object.keys`.
- everything else (`undefined`, bigint, symbol, function, class instances, `Date`, `Map`, sparse values): reject naming the path.

`cloneLosslessJson` calls `assertLosslessJson(value)` and returns `JSON.parse(JSON.stringify(value)) as T`. It is not called by the parsers before their own validation; it is the shared detach primitive.

Delete the plan-00 `tests/smoke.spec.ts`; this task's real suite replaces the placeholder and keeps the package's test count honest.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/json-error.spec.ts`

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add -A packages/session/dsh-invest-executor-session-format
git commit -m "feat(executor): add session format errors and lossless json"
```

---

### Task 2: Header schema

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/header.ts`
- Modify: `packages/session/dsh-invest-executor-session-format/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/header.spec.ts`

**Interfaces:**
- Consumes: `SessionFormatError`, `assertLosslessJson`, `cloneLosslessJson`.
- Produces:
  - `interface ComposedExecutorRef { executorId: string; pluginId: string; kind: string; mode: 'paper' | 'live'; accountId: string; venue: string; accountRef: string }`
  - `interface ExecutorSessionHeader { type: 'executor-session'; version: 1; executorSessionId: string; createdAt: number; origin: 'agent' | 'human'; compose: { executors: readonly ComposedExecutorRef[] }; risk: { mode: string; limits: Record<string, unknown> } }`
  - `parseExecutorSessionHeader(value: unknown): ExecutorSessionHeader`
  - `assertHeaderSequence(header: ExecutorSessionHeader): void`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { assertHeaderSequence, parseExecutorSessionHeader } from '../src/header.ts';

const valid = () => ({
  type: 'executor-session',
  version: 1,
  executorSessionId: 'es_1',
  createdAt: 1762596180000,
  origin: 'agent',
  compose: {
    executors: [{
      executorId: 'exec-perp',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      accountId: 'acc-1',
      venue: 'binance',
      accountRef: 'vault:binance-paper-01',
    }],
  },
  risk: { mode: 'human-approval', limits: { maxNotional: 30000 } },
});

test('accepts a header with compose.executors', () => {
  const header = parseExecutorSessionHeader(valid());
  expect(header.compose.executors).toHaveLength(1);
  expect(Object.isFrozen(header.compose.executors)).toBe(true);
});

test('rejects an empty executor set', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), compose: { executors: [] } })).toThrow(
    'missing-executors',
  );
});

test('rejects duplicate executor and account ids', () => {
  const duplicateExecutor = structuredClone(valid());
  duplicateExecutor.compose.executors.push({ ...duplicateExecutor.compose.executors[0]! });
  expect(() => parseExecutorSessionHeader(duplicateExecutor)).toThrow('invalid-header');

  const duplicateAccount = structuredClone(valid());
  duplicateAccount.compose.executors.push({
    ...duplicateAccount.compose.executors[0]!,
    executorId: 'exec-spot',
  });
  expect(() => parseExecutorSessionHeader(duplicateAccount)).toThrow('invalid-header');
});

test('rejects secret material anywhere in the header', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), apiSecret: 'x' })).toThrow('secret-field');
  const nested = structuredClone(valid());
  (nested.compose.executors[0] as unknown as Record<string, unknown>).apiKey = 'x';
  expect(() => parseExecutorSessionHeader(nested)).toThrow('secret-field');
});

test('rejects unknown fields and non-JSON limits', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), title: 'nope' })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(),
    risk: { mode: 'x', limits: { fn: () => 1 } },
  })).toThrow('invalid-header');
});

test('returns a frozen detached header', () => {
  const input = valid();
  const header = parseExecutorSessionHeader(input);
  input.executorSessionId = 'mutated';
  (input.risk.limits as Record<string, unknown>).maxNotional = 1;
  expect(header.executorSessionId).toBe('es_1');
  expect(header.risk.limits.maxNotional).toBe(30000);
  expect(Object.isFrozen(header)).toBe(true);
  expect(Object.isFrozen(header.risk.limits)).toBe(true);
});

test('assertHeaderSequence is callable on a parsed header', () => {
  expect(() => assertHeaderSequence(parseExecutorSessionHeader(valid()))).not.toThrow();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/header.spec.ts`

Expected: FAIL — cannot resolve `../src/header.ts`.

- [ ] **Step 3: Implement `header.ts`**

Parse order (each failure throws `SessionFormatError` with the shown code):

1. `value` must be a plain object (proto `Object.prototype` or `null`) — `invalid-header`.
2. Recursively scan every own key at every depth against `/secret|token|api[_-]?key|password|passphrase|private[_-]?key|credential|authorization|cookie/i` — `secret-field`. Do this before the unknown-key check so `{ apiSecret }` reports `secret-field`, not `invalid-header`.
3. Top-level keys must be a subset of exactly `type, version, executorSessionId, createdAt, origin, compose, risk` — an extra key is `invalid-header`. A missing `compose` (or a missing `compose.executors`) is `missing-executors`; a missing required scalar key is `invalid-header`.
4. `type === 'executor-session'`, `version === 1`.
5. `executorSessionId`: non-empty string of at most 512 characters, no control characters (`\u0000-\u001f`). Do not reject `/`, `\`, or `..` here; path encoding is plan 03's job.
6. `createdAt`: `Number.isSafeInteger(value) && value >= 0`.
7. `origin`: `'agent' | 'human'`.
8. `compose` keys equal exactly `executors`; `executors` length is 1–64.
9. Each executor: plain object with keys exactly `executorId, pluginId, kind, mode, accountId, venue, accountRef`; every string is non-empty and at most 200 characters; `mode` is `paper | live`. `accountRef` is an opaque vault reference, never a secret value.
10. `risk` keys equal exactly `mode, limits`; `mode` is a non-empty string; `limits` is a plain object validated by `assertLosslessJson(limits, 'invalid-header', '$.risk.limits')`.
11. `assertHeaderSequence(parsed)`.
12. `cloneLosslessJson`, then deep-freeze: each executor object, the executors array, `compose`, `risk.limits`, `risk`, and the header.

`assertHeaderSequence(header)` rejects a duplicate `executorId` or a duplicate `accountId` with `invalid-header` and a message naming the duplicate. It does not check event sequences; it exists because `compose.executors[]` is unique per executor *and* per account (v1: one executor holds exactly one account).

- [ ] **Step 4: Re-export and run test to verify it passes**

Replace `src/index.ts` with:

```ts
export * from './errors.ts';
export * from './json.ts';
export * from './header.ts';
```

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/header.spec.ts`

Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/header.ts packages/session/dsh-invest-executor-session-format/src/index.ts packages/session/dsh-invest-executor-session-format/tests/header.spec.ts
git commit -m "feat(executor): define executor session header"
```

---

### Task 3: Event registry and envelope

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/events.ts`
- Create: `packages/session/dsh-invest-executor-session-format/src/envelope.ts`
- Modify: `packages/session/dsh-invest-executor-session-format/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/envelope.spec.ts`

**Interfaces:**
- Consumes: `SessionFormatError`, `assertLosslessJson`, `cloneLosslessJson`.
- Produces:
  - `const EXECUTOR_EVENT_TYPES` — the 48 literal types, in group order, `as const`
  - `type ExecutorEventType = (typeof EXECUTOR_EVENT_TYPES)[number]`
  - `const EXECUTOR_EVENT_GROUPS` — the 15 literal group names, in group order
  - `type ExecutorEventGroup = (typeof EXECUTOR_EVENT_GROUPS)[number]`
  - `groupOf(type: ExecutorEventType): ExecutorEventGroup`
  - `isExecutorEventType(value: string): value is ExecutorEventType`
  - `type PluginRecordType = \`plugin:${string}\``
  - `interface ExecutorEvent { seq: number; time: number; type: ExecutorEventType | PluginRecordType; data: unknown; ignorable?: true }`
  - `parseExecutorEvent(value: unknown): ExecutorEvent`
  - `assertEventSequence(events: readonly ExecutorEvent[]): void`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { EXECUTOR_EVENT_TYPES, groupOf } from '../src/events.ts';
import { assertEventSequence, parseExecutorEvent } from '../src/envelope.ts';

test('has exactly the 15 first-class groups in spec order', () => {
  const groups = new Set(EXECUTOR_EVENT_TYPES.map((type) => groupOf(type)));
  expect([...groups]).toEqual([
    'session', 'link', 'turn', 'step', 'market', 'action', 'risk', 'venue',
    'order', 'fill', 'position', 'account', 'reconcile', 'error', 'title',
  ]);
});

test('lists exactly 48 first-class event types', () => {
  expect(EXECUTOR_EVENT_TYPES).toHaveLength(48);
  expect(new Set(EXECUTOR_EVENT_TYPES).size).toBe(48);
  expect(EXECUTOR_EVENT_TYPES).toContain('order/reconciled');
  expect(EXECUTOR_EVENT_TYPES).toContain('reconcile/assigned');
});

test('rejects an unknown first-class type', () => {
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'approval/request', data: {} })).toThrow(
    'unknown-event',
  );
});

test('accepts an unknown ignorable plugin record', () => {
  const event = parseExecutorEvent({ seq: 1, time: 1, type: 'plugin:foo', data: {}, ignorable: true });
  expect(event.type).toBe('plugin:foo');
  expect(event.ignorable).toBe(true);
});

test('plugin records and first-class events have opposite ignorable rules', () => {
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'plugin:foo', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({
    seq: 1, time: 1, type: 'order/ack', data: {}, ignorable: true,
  })).toThrow('invalid-event');
});

test('rejects a malformed envelope', () => {
  expect(() => parseExecutorEvent({ seq: 0, time: 1, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1.5, time: 1, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1.5, type: 'order/ack', data: {} })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'order/ack', data: {}, extra: 1 })).toThrow(
    'invalid-event',
  );
  expect(() => parseExecutorEvent(null)).toThrow('invalid-event');
});

test('rejects non-lossless data and detaches the returned event', () => {
  expect(() => parseExecutorEvent({
    seq: 1, time: 1, type: 'order/ack', data: { qty: Number.NaN },
  })).toThrow('invalid-event');

  const input = { seq: 1, time: 1, type: 'order/ack', data: { qty: 1 } };
  const event = parseExecutorEvent(input);
  input.data.qty = 2;
  expect(event.data).toEqual({ qty: 1 });
  expect(Object.isFrozen(event)).toBe(true);
});

test('assertEventSequence rejects gaps, duplicates and a non-1 start', () => {
  const ev = (seq: number) => ({ seq, time: 1, type: 'order/ack' as const, data: {} });
  expect(() => assertEventSequence([ev(1), ev(2)])).not.toThrow();
  expect(() => assertEventSequence([ev(2)])).toThrow('sequence');
  expect(() => assertEventSequence([ev(1), ev(3)])).toThrow('sequence');
  expect(() => assertEventSequence([ev(1), ev(1)])).toThrow('sequence');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/envelope.spec.ts`

Expected: FAIL — cannot resolve `../src/events.ts`.

- [ ] **Step 3: Implement the registry and parser**

`events.ts` declares the literal tuple in this exact order (48 entries):

```text
session/created, session/running, session/paused, session/stopped, session/interrupted,
session/failed, session/policy,
link/agent, link/unlinked, link/repaired,
turn/start, turn/end,
step/start, step/end,
market/stream/open, market/stream/error, market/stream/close, market/bar,
market/observation, market/gap,
action/call, action/result, action/rejected,
risk/assess, risk/kill-switch,
venue/call, venue/result, venue/error,
order/intent, order/submitted, order/ack, order/partial, order/filled, order/canceled,
order/rejected, order/expired, order/unknown, order/reconciled,
fill/fill, position/snapshot, account/snapshot,
reconcile/started, reconcile/drift, reconcile/assigned, reconcile/resolved, reconcile/failed,
error/error, title/title
```

`EXECUTOR_EVENT_GROUPS` is the 15-name tuple in the same order. `groupOf(type)` returns the substring before the first `/` (typed as `ExecutorEventGroup`). `isExecutorEventType(value)` is a `Set` lookup built once at module load.

`envelope.ts` parse order:

1. `value` is a plain object — `invalid-event`.
2. Keys are a subset of exactly `seq, time, type, data, ignorable` — `invalid-event` names the extra key.
3. `seq`: `Number.isSafeInteger(seq) && seq >= 1` — `invalid-event`.
4. `time`: `Number.isSafeInteger(time) && time >= 0` — `invalid-event`.
5. `type`: non-empty string; `ignorable` is absent or exactly `true`.
6. Resolve the type:
   - in `EXECUTOR_EVENT_TYPES` and `ignorable` absent → first-class event;
   - starts with `plugin:` and `ignorable === true` and the suffix is non-empty → plugin record;
   - starts with `plugin:` but not ignorable → `invalid-event` ("plugin record must be ignorable");
   - anything else → `unknown-event`.
7. `data` is present, and `assertLosslessJson(data, 'invalid-event', '$.data')` passes.
8. Return `Object.freeze({ seq, time, type, data: cloneLosslessJson(data), ...(ignorable ? { ignorable: true } : {}) })`.

`assertEventSequence(events)` requires `events[0].seq === 1` and each subsequent `seq === previous + 1`; otherwise `new SessionFormatError('sequence', ...)` naming the index and both values. An empty array is valid (a header-only log).

- [ ] **Step 4: Re-export and run test to verify it passes**

Append to `src/index.ts`:

```ts
export * from './events.ts';
export * from './envelope.ts';
```

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/envelope.spec.ts`

Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/events.ts packages/session/dsh-invest-executor-session-format/src/envelope.ts packages/session/dsh-invest-executor-session-format/src/index.ts packages/session/dsh-invest-executor-session-format/tests/envelope.spec.ts
git commit -m "feat(executor): define 15-group event envelope"
```

---

### Task 4: Action, order, fill, and reconcile payload guards

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/payloads.ts`
- Modify: `packages/session/dsh-invest-executor-session-format/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/payloads.spec.ts`

**Interfaces:**
- Consumes: `SessionFormatError`, `assertLosslessJson`.
- Produces:
  - `type ActionTarget = { kind: 'compose' } | { kind: 'executor'; executorId: string; accountId: string }`
  - `interface ExecutorActionCall { actionId; name; actor: 'human'|'agent'|'loop'|'automation'; admission: 'immediate'|'next-step'|'next-turn'|'inject'; target: ActionTarget; args: unknown; rationale?: string; strategyRef?: string; agentCallId?: string | null }`
  - `interface ExecutorApproval { outcome: 'approved'|'rejected'; decidedBy: string; decidedAt?: number; decisionSource: 'human'|'agent'|'timeout'; policy: string; deadline: number }`
  - `interface ExecutorActionResult { actionId: string; status: 'accepted'|'rejected'|'unknown'; approval?: ExecutorApproval; data?: unknown }`
  - `type ExecutorOrderStatus = 'intent'|'submitted'|'ack'|'partial'|'filled'|'canceled'|'rejected'|'expired'|'unknown'|'reconciled'`
  - `interface ExecutorOrderEvent { executorId; accountId; mode: 'paper'|'live'; clientOrderId; status: ExecutorOrderStatus; orderId?: string; qty?: number; price?: number; kind?: 'standard'|'protective' }`
  - `interface ExecutorFillEvent { fillId; orderId; executorId; accountId; mode: 'paper'|'live'; qty: number; price: number; fee: number; source: 'session'|'external'|'reconciled' }`
  - `assertActionCall(data: unknown): asserts data is ExecutorActionCall`
  - `assertActionResult(data: unknown): asserts data is ExecutorActionResult`
  - `assertOrderEvent(data: unknown): asserts data is ExecutorOrderEvent`
  - `assertFillEvent(data: unknown): asserts data is ExecutorFillEvent`
  - `assertReconcileResolved(data: unknown): asserts data is { executorId?: string; diff: readonly { field: string; local: string; external: string }[]; resolvedBy: string }`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import {
  assertActionCall,
  assertActionResult,
  assertFillEvent,
  assertOrderEvent,
  assertReconcileResolved,
} from '../src/payloads.ts';

const call = (target: unknown) => ({
  actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});

test('rejects an action without a target and unknown target kinds', () => {
  expect(() => assertActionCall({
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', args: {},
  })).toThrow('target');
  expect(() => assertActionCall(call({ kind: 'host' }))).toThrow('target');
  expect(() => assertActionCall(call({ kind: 'executor', executorId: 'e' }))).toThrow('target');
});

test('accepts compose and executor targets', () => {
  expect(() => assertActionCall(call({ kind: 'compose' }))).not.toThrow();
  expect(() => assertActionCall(call({ kind: 'executor', executorId: 'e', accountId: 'a' }))).not.toThrow();
});

test('rejects unknown action fields and non-lossless args', () => {
  expect(() => assertActionCall({ ...call({ kind: 'compose' }), note: 'x' })).toThrow('invalid-event');
  expect(() => assertActionCall({ ...call({ kind: 'compose' }), args: { qty: Number.NaN } })).toThrow(
    'invalid-event',
  );
});

test('accepts approval only as a result field with its full shape', () => {
  expect(() => assertActionResult({
    actionId: 'a',
    status: 'accepted',
    approval: {
      outcome: 'approved', decidedBy: 'u', decisionSource: 'human',
      policy: 'human-approval', deadline: 1,
    },
  })).not.toThrow();

  expect(() => assertActionResult({ actionId: 'a', status: 'done' })).toThrow('result');
  expect(() => assertActionResult({ actionId: 'a', status: 'accepted', approval: { outcome: 'approved' } })).toThrow(
    'approval',
  );
});

test('keeps order/unknown representable and requires identity fields', () => {
  const order = {
    executorId: 'e', accountId: 'a', mode: 'paper', clientOrderId: 'c', status: 'unknown',
  };
  expect(() => assertOrderEvent(order)).not.toThrow();
  expect(() => assertOrderEvent({ ...order, mode: undefined })).toThrow('mode');
  expect(() => assertOrderEvent({ ...order, status: 'done' })).toThrow('status');
  expect(() => assertOrderEvent({ ...order, status: 'reconciled' })).not.toThrow();
});

test('requires fills to be keyed and reconciled events to carry a diff', () => {
  const fill = {
    fillId: 'f', orderId: 'o', executorId: 'e', accountId: 'a', mode: 'paper',
    qty: 1, price: 2, fee: 0, source: 'session',
  };
  expect(() => assertFillEvent(fill)).not.toThrow();
  expect(() => assertFillEvent({ ...fill, source: 'manual' })).toThrow('fill');
  expect(() => assertFillEvent({ ...fill, fillId: '' })).toThrow('fill');

  expect(() => assertReconcileResolved({ diff: [], resolvedBy: 'reconcile' })).not.toThrow();
  expect(() => assertReconcileResolved({ resolvedBy: 'x' })).toThrow('reconcile');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads.spec.ts`

Expected: FAIL — cannot resolve `../src/payloads.ts`.

- [ ] **Step 3: Implement the guards**

Shared helpers (file-local): `plainObject(value)`, `nonEmptyString(value, max = 200)`, `allowedKeys(data, keys, label)`. Every rejection is `new SessionFormatError('invalid-event', '<label> ...')` so the test's substring matches (`target`, `result`, `approval`, `mode`, `status`, `fill`, `reconcile`, `invalid-event`).

- `assertActionCall`: plain object; keys subset of `actionId, name, actor, admission, target, args, rationale, strategyRef, agentCallId`; `actionId`/`name` non-empty strings; `actor` and `admission` in their unions; `args` present and lossless; optional `rationale`/`strategyRef` non-empty strings; `agentCallId` string or `null`.
  Target: plain object, keys exactly `kind` or `kind, executorId, accountId`; `kind: 'compose'` has no executor fields; `kind: 'executor'` requires non-empty `executorId` and `accountId`; any other kind rejects. Do not accept `kind: 'host'`; the spec's `host` target is not implemented by plans 01–14 (see the plan report).
- `assertActionResult`: plain object; keys subset of `actionId, status, approval, data`; `actionId` non-empty; `status` in the union; `data` lossless when present; `approval` when present is a plain object with keys subset of `outcome, decidedBy, decidedAt, decisionSource, policy, deadline`, `outcome` in `approved|rejected`, `decidedBy`/`policy` non-empty strings, `decisionSource` in `human|agent|timeout`, `deadline` a non-negative safe integer, `decidedAt` optional non-negative safe integer.
- `assertOrderEvent`: plain object; keys subset of `executorId, accountId, mode, clientOrderId, status, orderId, qty, price, kind`; identity fields and `clientOrderId` non-empty; `status` in the union; optional `orderId` non-empty; optional `qty`/`price` finite non-negative numbers; optional `kind` in `standard|protective`. `order/reconciled` uses the same required identity fields.
- `assertFillEvent`: plain object; keys subset of `fillId, orderId, executorId, accountId, mode, qty, price, fee, source`; ids non-empty; `mode` in the union; `qty > 0`, `price > 0`, `fee >= 0` all finite; `source` in the union.
- `assertReconcileResolved`: plain object; keys subset of `executorId, diff, resolvedBy`; `diff` an array of `{ field, local, external }` non-empty strings (non-lossless entries reject); `resolvedBy` non-empty string; optional `executorId` non-empty string.

- [ ] **Step 4: Re-export and run test to verify it passes**

Append to `src/index.ts`:

```ts
export * from './payloads.ts';
```

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads.spec.ts`

Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/payloads.ts packages/session/dsh-invest-executor-session-format/src/index.ts packages/session/dsh-invest-executor-session-format/tests/payloads.spec.ts
git commit -m "feat(executor): validate action and trade event payloads"
```

---

### Task 5: Remaining guards, dispatch, and the public surface

**Files:**
- Create: `packages/session/dsh-invest-executor-session-format/src/payloads-market.ts`
- Create: `packages/session/dsh-invest-executor-session-format/src/dispatch.ts`
- Modify: `packages/session/dsh-invest-executor-session-format/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/payloads-market.spec.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/public-surface.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–4.
- Produces:
  - `assertMarketBar`, `assertVenueCall`, `assertRiskAssess`, `assertErrorEvent`, `assertTitleEvent`
  - `assertSessionEvent`, `assertLinkEvent`, `assertTurnEvent`, `assertStepEvent`, `assertPositionSnapshot`, `assertAccountSnapshot`
  - `assertExecutorEventData(event: ExecutorEvent): void` — dispatches `action/call`, `action/result`, `order/*`, `fill/fill`, `reconcile/resolved`, `market/bar`, `venue/call`, `risk/assess`, `error/error`, `title/title`, `position/snapshot`, `account/snapshot`; every other type passes (the envelope is its only contract).

- [ ] **Step 1: Write the failing guard test**

```ts
import { expect, test } from 'vitest';
import {
  assertAccountSnapshot,
  assertErrorEvent,
  assertMarketBar,
  assertPositionSnapshot,
  assertRiskAssess,
  assertTitleEvent,
  assertVenueCall,
} from '../src/payloads-market.ts';

test('market/bar requires a closed bar with a finite price', () => {
  const bar = {
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100, price: 68420.5,
  };
  expect(() => assertMarketBar(bar)).not.toThrow();
  expect(() => assertMarketBar({ ...bar, timeframe: '' })).toThrow('market');
  expect(() => assertMarketBar({ ...bar, price: Number.NaN })).toThrow('market');
  expect(() => assertMarketBar({ ...bar, closeTime: 1.5 })).toThrow('market');
});

test('venue/call carries the request identity', () => {
  const call = { requestId: 'r', executorId: 'e', accountId: 'a', mode: 'paper' };
  expect(() => assertVenueCall(call)).not.toThrow();
  expect(() => assertVenueCall({ ...call, mode: 'testnet' })).toThrow('venue');
});

test('risk/assess and error/error use closed vocabularies', () => {
  expect(() => assertRiskAssess({ decision: 'ask', scope: 'account' })).not.toThrow();
  expect(() => assertRiskAssess({ decision: 'maybe', scope: 'account' })).toThrow('risk');
  expect(() => assertErrorEvent({ code: 'timeout', retryable: true, unknown: false })).not.toThrow();
  expect(() => assertErrorEvent({ code: 'timeout', retryable: 'yes', unknown: false })).toThrow('error');
});

test('title/title keeps the two title sources', () => {
  expect(() => assertTitleEvent({ text: '执行会话 · binance/perp · paper', source: 'auto' })).not.toThrow();
  expect(() => assertTitleEvent({ text: 'x', source: 'llm' })).toThrow('title');
  expect(() => assertTitleEvent({ text: '', source: 'manual' })).toThrow('title');
});

test('snapshots carry executor/account identity', () => {
  expect(() => assertPositionSnapshot({
    executorId: 'e', account: 'a', instrument: 'BTCUSDT', mode: 'paper', qty: 1, avg: 2,
  })).not.toThrow();
  expect(() => assertPositionSnapshot({ executorId: 'e', account: 'a', mode: 'paper' })).toThrow(
    'position',
  );
  expect(() => assertAccountSnapshot({
    executorId: 'e', account: 'a', mode: 'paper', balances: [], margin: {}, equity: 0,
  })).not.toThrow();
  expect(() => assertAccountSnapshot({ executorId: 'e', account: 'a', mode: 'paper' })).toThrow(
    'account',
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads-market.spec.ts`

Expected: FAIL — cannot resolve `../src/payloads-market.ts`.

- [ ] **Step 3: Implement `payloads-market.ts` and `dispatch.ts`**

Guard requirements (all use the same `plainObject`/`nonEmptyString`/`allowedKeys` helpers copied from `payloads.ts`; label the errors `market`, `venue`, `risk`, `error`, `title`, `position`, `account`, `session`, `link`, `turn`, `step` respectively):

- `assertMarketBar`: keys subset `venue, instrument, timeframe, closeTime, price, source`; strings non-empty; `closeTime` non-negative safe integer; `price` finite and `> 0`; optional `source` string.
- `assertVenueCall`: keys subset `requestId, executorId, accountId, mode`; strings non-empty; `mode` paper/live.
- `assertRiskAssess`: keys subset `scope, decision, limit, used, policy`; `scope` non-empty; `decision` in `allow|deny|ask`; optional `limit`/`used` finite non-negative numbers; optional `policy` string.
- `assertErrorEvent`: keys subset `code, retryable, unknown, venue`; `code` non-empty; `retryable` and `unknown` booleans; optional `venue` string.
- `assertTitleEvent`: keys subset `text, source`; `text` non-empty string of at most 200 chars; `source` in `auto|manual`.
- `assertSessionEvent`: when `status` is present it must be one of `created,running,paused,stopped,interrupted,failed`; when `reason` is present it is a non-empty string; `policy` may be any lossless value. This guard accepts `{}` because a writer may record only the event type.
- `assertLinkEvent`: `sessionId` and `linkId` non-empty strings; optional `agentLogSeq` non-negative safe integer.
- `assertTurnEvent`: optional `trigger` non-empty string; optional `bars` array of lossless values; optional `reason` string.
- `assertStepEvent`: optional `marketCall`/`venueCall` booleans; optional `result` lossless value.
- `assertPositionSnapshot`: keys subset `executorId, account, instrument, mode, qty, avg`; all four identity strings non-empty; `mode` paper/live; `qty`/`avg` finite numbers (`qty` may be negative for shorts).
- `assertAccountSnapshot`: keys subset `executorId, account, mode, balances, margin, equity`; identity strings non-empty; `mode` paper/live; `balances` an array; `margin` a plain object or absent; `equity` a finite number or absent.

`dispatch.ts` signature and table:

```ts
import type { ExecutorEvent } from './envelope.ts';
export function assertExecutorEventData(event: ExecutorEvent): void;
```

| type | guard |
|---|---|
| `action/call` | `assertActionCall` |
| `action/result` | `assertActionResult` |
| types starting `order/` | `assertOrderEvent` |
| `fill/fill` | `assertFillEvent` |
| `reconcile/resolved` | `assertReconcileResolved` |
| `market/bar` | `assertMarketBar` |
| `venue/call` | `assertVenueCall` |
| `risk/assess` | `assertRiskAssess` |
| `error/error` | `assertErrorEvent` |
| `title/title` | `assertTitleEvent` |
| `position/snapshot` / `account/snapshot` | the snapshot guards |
| everything else | return without touching `data` |

- [ ] **Step 4: Write the failing public-surface test**

```ts
import { expect, test } from 'vitest';
import {
  assertEventSequence,
  assertExecutorEventData,
  parseExecutorEvent,
  parseExecutorSessionHeader,
} from '../src/index.ts';

const header = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1762596180000,
  origin: 'human',
  compose: { executors: [{
    executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper',
    accountId: 'a1', venue: 'binance', accountRef: 'vault:binance-paper-01',
  }] },
  risk: { mode: 'human-approval', limits: {} },
};

const rawEvents = [
  { seq: 1, time: 1, type: 'session/created', data: {} },
  { seq: 2, time: 2, type: 'link/agent', data: { sessionId: 'agent-1', linkId: 'l1' } },
  { seq: 3, time: 3, type: 'action/call', data: {
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'e1', accountId: 'a1' }, args: {},
  } },
  { seq: 4, time: 4, type: 'order/ack', data: {
    executorId: 'e1', accountId: 'a1', mode: 'paper', clientOrderId: 'c1', status: 'ack',
  } },
  { seq: 5, time: 5, type: 'fill/fill', data: {
    fillId: 'f1', orderId: 'o1', executorId: 'e1', accountId: 'a1', mode: 'paper',
    qty: 1, price: 2, fee: 0, source: 'session',
  } },
  { seq: 6, time: 6, type: 'title/title', data: { text: '执行会话 · binance/perp · paper', source: 'auto' } },
];

test('parses a header and a small log through the public entry', () => {
  expect(parseExecutorSessionHeader(header).compose.executors).toHaveLength(1);
  const events = rawEvents.map(parseExecutorEvent);
  expect(() => assertEventSequence(events)).not.toThrow();
  for (const event of events) assertExecutorEventData(event);
});

test('rejects a log with a gap and a log with an unknown first-class type', () => {
  expect(() => assertEventSequence([rawEvents[0], rawEvents[2]].map(parseExecutorEvent))).toThrow(
    'sequence',
  );
  expect(() => parseExecutorEvent({ seq: 1, time: 1, type: 'checkpoint/saved', data: {} })).toThrow(
    'unknown-event',
  );
});
```

- [ ] **Step 5: Re-export and run both test files**

Append to `src/index.ts`:

```ts
export * from './payloads-market.ts';
export * from './dispatch.ts';
```

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/payloads-market.spec.ts tests/public-surface.spec.ts`

Expected: PASS (7 tests).

Then run the package's full suite and typecheck:

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run`

Expected: PASS (32 tests across six files).

Run: `pnpm --filter dsh-invest-executor-session-format run typecheck`

Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format
git commit -m "feat(executor): complete session format guards and public surface"
```
