# Executor Session Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide the executor-session handle that binds an immutable header to a persistence writer, assigns and validates `seq`, validates executor/account targets, tracks the session state machine, and exposes a replayable event stream.

**Architecture:** The session is a thin lifecycle wrapper over `ExecutorSessionPersistence`. It owns the `seq` counter and the state derived from `session/*` events, validates every event against the header's fixed executor set, and never writes a second file. It does not drive the loop or project state. `create` validates the header; `open` reuses the persisted header, replays the log, and continues at the persisted `lastSeq`. All mutations are serialized through one promise chain so two concurrent `append` calls cannot both claim the same `seq`.

**Tech Stack:** TypeScript 7.0.2, Vitest 3.2.4, `dsh-invest-executor-session-format`, `dsh-invest-executor-session-persistence`.

**Spec:** `docs/invest/index.html` §03 / §08 / §09 / §11.

## Global Constraints

- `ExecutorSession` and `ComposeExecutor` are 1:1; this package creates the record, not the driver.
- The header is immutable; no title/status/link mutation on the header. `link/agent` and `title/title` are events.
- One writer per session; `append` accepts only `seq === lastSeq + 1` (1-based), in batch order.
- `create` parses the header and maps a format failure to `invalid-header`; `duplicate` from persistence propagates unchanged.
- `open` reuses `writer.header`, reads the log, verifies `seq` continuity, and continues at the persisted tail; it never appends `session/created` again.
- An `action/call` target may be `{ kind: 'compose' }`; an executor target must name an executor *and* its account from the header. Any other event carrying a string `executorId` (and optional `accountId`) must match the header too.
- `stopped` is terminal. Illegal `session/*` transitions reject `invalid-transition` before touching persistence.
- `close` sets the closed flag, releases the writer, and is idempotent; it does not flush a pending batch (there is none: `append` writes before resolving) and it never materializes an unwritten session. Every later `append`/`flush` rejects `closed`.
- `close` before any append leaves `lastSeq` 0 and an empty log; it must not synthesize events.
- No session sidecars and no reuse of the agent-session event format.
- The header always carries `clock` (`ExecutorSessionClock`, plan 01). `create` parses the header as given and `open` re-parses `writer.header`; neither applies a default and neither calls `resolveSessionClock`. The creation-time default belongs to the header builder (plan 01), before `createExecutorSession`; a missing clock is `invalid-header`, not an implicit `every 60_000`.

## Review Focus

- Appending a batch whose `seq` is not exactly `lastSeq + 1` rejects before persistence is called, and `lastSeq` is unchanged.
- An event targeting an executor/account not in the header rejects; a compose target is always allowed.
- `close` before any append leaves an empty log; reopening an in-memory session yields `lastSeq` 0 and no invented `session/created` (a JSONL session that was never materialized is `not-found`, per plan 03).
- Reopening an existing session continues from the persisted last seq, not zero, and replay returns the same order and payloads.
- Two concurrent `append` calls must land as `[1, 2]`, not both claim `1`.
- A `session/running` after `session/stopped` rejects and leaves the log at the stopped tail.

---

## File Structure

| Path | Create / Modify | Responsibility | Public surface |
|---|---|---|---|
| `packages/session/dsh-invest-executor-session/package.json` | modify | Add the format + persistence workspace dependencies and `pnpm install` | — |
| `.../src/errors.ts` | create | Lifecycle error class and codes | `SessionLifecycleError`, `SessionLifecycleErrorCode` |
| `.../src/state.ts` | create | Session state machine | `ExecutorSessionState`, `EXECUTOR_SESSION_TRANSITIONS`, `stateAfter`, `reduceExecutorSessionState` |
| `.../src/session.ts` | create | Handle, create/open, append validation, replay, close | `ExecutorSessionHandle`, `createExecutorSession`, `openExecutorSession` |
| `.../src/index.ts` | modify (replace placeholder) | Package entry | re-exports `errors.ts`, `state.ts`, `session.ts` |
| `.../tests/session.spec.ts` | create | Task 1 tests | — |
| `.../tests/session-append.spec.ts` | create | Task 2 tests | — |
| `.../tests/session-stream.spec.ts` | create | Task 3 tests | — |
| `.../tests/state.spec.ts` | create | Task 4 tests | — |
| `.../tests/recovery.spec.ts` | create | Task 5 tests | — |

Dependency direction: `session → format, persistence`; `state.ts → errors.ts, format`; `errors.ts` imports nothing. Tests may import `dsh-invest-executor-session-persistence/testing` for `sampleHeader`; production code must not import the `./testing` subpath.

---

### Task 1: Create and open a session handle

**Files:**
- Create: `packages/session/dsh-invest-executor-session/src/errors.ts`
- Create: `packages/session/dsh-invest-executor-session/src/session.ts`
- Create: `packages/session/dsh-invest-executor-session/src/index.ts`
- Modify: `packages/session/dsh-invest-executor-session/package.json`
- Test: `packages/session/dsh-invest-executor-session/tests/session.spec.ts`

**Interfaces:**
- Consumes: `parseExecutorSessionHeader`, `assertEventSequence`, `ExecutorEvent`, `ExecutorSessionHeader` from format; `ExecutorSessionPersistence`, `ExecutorSessionWriter`, `PersistenceError` from persistence.
- Produces:
  - `type SessionLifecycleErrorCode = 'invalid-header' | 'not-found' | 'sequence' | 'foreign-target' | 'invalid-target' | 'invalid-transition' | 'closed'`
  - `class SessionLifecycleError extends Error { readonly code: SessionLifecycleErrorCode }`
  - `interface ExecutorSessionHandle { readonly id: string; readonly header: ExecutorSessionHeader; readonly lastSeq: number; readonly state: string; append(events: readonly ExecutorEvent[]): Promise<void>; flush(): Promise<void>; close(): Promise<void>; events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent> }` (Task 4 narrows `state` to `ExecutorSessionState`)
  - `createExecutorSession(options: { header: ExecutorSessionHeader; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>`
  - `openExecutorSession(options: { executorSessionId: string; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>`

Both entry points treat `header.clock` as required input: `create` parses the caller's header, and `open` re-parses the persisted header. A missing clock is `invalid-header` on either path; this package never substitutes `{ schedule: { kind: 'every', everyMs: 60_000 } }`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'] = 'session/created'): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

test('creates, appends, closes, and reopens at the persisted seq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const header = sampleHeader('es_1');
  const handle = await createExecutorSession({ header, persistence });
  expect(handle.id).toBe('es_1');
  expect(handle.lastSeq).toBe(0);
  await handle.append([ev(1)]);
  expect(handle.lastSeq).toBe(1);
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(reopened.lastSeq).toBe(1);
  expect(reopened.header).toEqual(header);
  await expect(reopened.append([ev(3)])).rejects.toMatchObject({ code: 'sequence' });
  await reopened.close();
});

test('create propagates a duplicate from persistence', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await expect(
    createExecutorSession({ header: sampleHeader('es_1'), persistence }),
  ).rejects.toMatchObject({ code: 'duplicate' });
});

test('create rejects a secret-bearing header as invalid-header', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const bad = { ...sampleHeader('es_1'), apiSecret: 'x' } as unknown as ExecutorSessionHeader;
  await expect(createExecutorSession({ header: bad, persistence })).rejects.toMatchObject({
    code: 'invalid-header',
  });
  expect(await persistence.list()).toEqual([]);
});

test('open rejects a missing session as not-found', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(
    openExecutorSession({ executorSessionId: 'missing', persistence }),
  ).rejects.toMatchObject({ code: 'not-found' });
});
```

`sampleHeader` comes from plan 02 and includes `clock: { schedule: { kind: 'every', everyMs: 60_000 } }` (`ExecutorSessionHeader.clock: ExecutorSessionClock`). `expect(reopened.header).toEqual(header)` therefore also pins that `open` re-parses the stored clock unchanged. The creation-time default lives in plan 01's `resolveSessionClock` at the header builder: `createExecutorSession` receives an already-resolved header and must not repeat that default.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session.spec.ts`

Expected: FAIL — cannot resolve `../src/session.ts`.

- [ ] **Step 3: Implement errors, create, and open**

`SessionLifecycleError` sets `name`, `code`, and a message prefixed with the code.

`createExecutorSession`:
1. `parseExecutorSessionHeader(options.header)`; the header must already carry `clock` — parse it, do not default it, and do not call `resolveSessionClock` here; catch a `SessionFormatError` and throw `new SessionLifecycleError('invalid-header', error.message, { cause: error })`.
2. `const writer = await options.persistence.create(parsed)`; a `PersistenceError('duplicate')` propagates unchanged (assert `error instanceof PersistenceError` first so an unexpected error is not relabelled).
3. Return a handle over `writer` with `lastSeq = 0`, `state = 'created'`, and the parsed header.

`openExecutorSession`:
1. `const writer = await options.persistence.open(id)`; `not-found`/`duplicate` propagate unchanged.
2. In a `try`: re-parse `writer.header` (including its required `clock`; never resolve a default here); on failure throw `invalid-header`. `events = await options.persistence.read(id)`; `assertEventSequence(events)`; map a format `sequence` error to `SessionLifecycleError('sequence')`. Set `lastSeq = events.at(-1)?.seq ?? 0`. `state` is `'created'` until Task 4 wires `reduceExecutorSessionState`.
3. In a `catch`: `await writer.close().catch(() => {})` and rethrow. This is the lock-release path for a corrupt header, a corrupt log, or a missing event.

`src/index.ts` is `export * from './errors.ts'; export * from './session.ts';` (Task 4 adds `state.ts`). In `package.json`, add:

```json
"dependencies": {
  "dsh-invest-executor-session-format": "workspace:*",
  "dsh-invest-executor-session-persistence": "workspace:*"
}
```

and run `pnpm install` at the repository root.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session.spec.ts`

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session/package.json packages/session/dsh-invest-executor-session/src packages/session/dsh-invest-executor-session/tests/session.spec.ts pnpm-lock.yaml
git commit -m "feat(executor): add executor session lifecycle handle"
```

---

### Task 2: Append sequencing and target validation

**Files:**
- Modify: `packages/session/dsh-invest-executor-session/src/session.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/session-append.spec.ts`

**Interfaces:**
- Consumes: `assertActionCall`, `ActionTarget`, `ExecutorSessionHeader` from format.
- Produces: `append` validation that runs before `writer.append`, plus the serialized mutation queue.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown = {}): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data,
});
const call = (seq: number, target: ActionTarget): ExecutorEvent => ev(seq, 'action/call', {
  actionId: `a${seq}`, name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});
const order = (seq: number, executorId: string, accountId: string): ExecutorEvent => ev(seq, 'order/ack', {
  executorId, accountId, mode: 'paper', clientOrderId: `c${seq}`, status: 'ack',
});

test('rejects a non-contiguous batch before persistence and keeps lastSeq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack'), ev(2, 'order/ack')]);
  await expect(handle.append([ev(4, 'order/ack')])).rejects.toMatchObject({ code: 'sequence' });
  expect(handle.lastSeq).toBe(2);
  expect(await persistence.read('es_1')).toHaveLength(2);
  await handle.close();
});

test('serializes concurrent appends instead of double-claiming a seq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await Promise.all([handle.append([ev(1, 'order/ack')]), handle.append([ev(2, 'order/ack')])]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
  await handle.close();
});

test('rejects foreign executor and account targets', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await expect(handle.append([call(1, { kind: 'executor', executorId: 'missing', accountId: 'acc-1' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([call(1, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'other' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([order(1, 'exec-1', 'other')])).rejects.toMatchObject({
    code: 'foreign-target',
  });
  expect(await persistence.read('es_1')).toEqual([]);
  await handle.close();
});

test('accepts compose targets and matching executor/account targets', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([call(1, { kind: 'compose' })]);
  await handle.append([call(2, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'acc-1' })]);
  await handle.append([order(3, 'exec-1', 'acc-1')]);
  expect(handle.lastSeq).toBe(3);
  await handle.close();
});

test('rejects a malformed executor target as invalid-target', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  const target = { kind: 'executor', executorId: 'paper:binance:spot' } as unknown as ActionTarget;
  await expect(handle.append([call(1, target)])).rejects.toMatchObject({ code: 'invalid-target' });
  expect(await persistence.read('es_1')).toEqual([]);
  await handle.close();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-append.spec.ts`

Expected: FAIL — foreign targets and gaps are accepted, so the assertions fail.

- [ ] **Step 3: Implement append validation and the queue**

`append(events)`:

1. If `closed` → `SessionLifecycleError('closed')`.
2. If `events.length === 0` → resolve.
3. Enqueue the whole validation + write on the handle's promise chain (`#queue = #queue.then(run, run)`), so two calls cannot read the same `lastSeq`.
4. Inside the queue: `expected = lastSeq + 1`; for each event require `Number.isSafeInteger(event.seq) && event.seq === expected++`, else `SessionLifecycleError('sequence', \`expected seq ...\`)`.
5. Validate targets for every event:
   - `action/call`: `assertActionCall(event.data)` (catch `SessionFormatError` → `invalid-target`); `target.kind === 'compose'` is always allowed; `target.kind === 'executor'` requires `findExecutor(header, target.executorId, target.accountId)`.
   - `action/rejected`: if `data.target` exists, apply the same rule.
   - Any other event whose `data` is a plain object with a string `executorId`: require a header entry with that `executorId`; when `data.accountId` is also a string, the same entry's `accountId` must equal it. An `accountId` without `executorId` requires exactly one header entry with that account.
   - A mismatch → `SessionLifecycleError('foreign-target', ...)`; no `writer.append` call.
6. `await writer.append(events)`; on `PersistenceError('duplicate')` (a writer-side race) throw `SessionLifecycleError('sequence', ..., { cause })`; other persistence errors propagate.
7. On success set `lastSeq` to the last event's seq (Task 4 additionally advances `state`).

`#queue` must be per handle and must carry a rejection forward without breaking the chain (attach a no-op catch to the stored promise, return the caller's promise).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-append.spec.ts`

Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session/src/session.ts packages/session/dsh-invest-executor-session/tests/session-append.spec.ts
git commit -m "feat(executor): validate executor session append targets"
```

---

### Task 3: Event stream and close semantics

**Files:**
- Modify: `packages/session/dsh-invest-executor-session/src/session.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/session-stream.spec.ts`

**Interfaces:**
- Consumes: `ExecutorSessionPersistence.read`, `ExecutorSessionWriter.flush/close`.
- Produces:
  - `events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>` — `fromSeq` is inclusive and defaults to `0` (all events).
  - `flush()` (explicit durability barrier) and idempotent `close()` (release only); `append`/`flush` after close reject `closed`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import {
  createMemoryExecutorSessionPersistence,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type']): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

function recording(persistence: ExecutorSessionPersistence) {
  const calls: string[] = [];
  const wrap = (writer: ExecutorSessionWriter): ExecutorSessionWriter => ({
    executorSessionId: writer.executorSessionId,
    header: writer.header,
    append: (events) => writer.append(events),
    flush: async () => { calls.push('flush'); await writer.flush(); },
    close: async () => { calls.push('close'); await writer.close(); },
  });
  return {
    calls,
    persistence: {
      create: async (header) => wrap(await persistence.create(header)),
      open: async (id) => wrap(await persistence.open(id)),
      list: () => persistence.list(),
      read: (id) => persistence.read(id),
    } satisfies ExecutorSessionPersistence,
  };
}

test('events replays in order from an inclusive seq and stops at the tail', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack'), ev(2, 'order/ack'), ev(3, 'order/ack')]);

  const seqs: number[] = [];
  for await (const event of handle.events({ fromSeq: 2 })) seqs.push(event.seq);
  expect(seqs).toEqual([2, 3]);
  await handle.close();
});

test('a later events call sees a new tail from the beginning', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'order/ack')]);
  await handle.append([ev(2, 'order/ack')]);
  const seqs: number[] = [];
  for await (const event of handle.events()) seqs.push(event.seq);
  expect(seqs).toEqual([1, 2]);
  await handle.close();
});

test('close releases the writer, does not flush, and is idempotent', async () => {
  const recorder = recording(createMemoryExecutorSessionPersistence());
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence: recorder.persistence });
  await handle.append([ev(1, 'order/ack')]);
  await handle.close();
  await handle.close();
  expect(recorder.calls).toEqual(['close']);
  await expect(handle.append([ev(2, 'order/ack')])).rejects.toMatchObject({ code: 'closed' });
  await expect(handle.flush()).rejects.toMatchObject({ code: 'closed' });
});

test('flush delegates to the writer even before an append', async () => {
  const recorder = recording(createMemoryExecutorSessionPersistence());
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence: recorder.persistence });
  await handle.flush();
  expect(recorder.calls).toEqual(['flush']);
  const seqs: number[] = [];
  for await (const event of handle.events()) seqs.push(event.seq);
  expect(seqs).toEqual([]);
  await handle.close();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-stream.spec.ts`

Expected: FAIL — `events`/`flush` are missing or `close` does not call the writer's flush.

- [ ] **Step 3: Implement the stream and close**

- `events({ fromSeq = 0 } = {})`: an `async function*` that takes one snapshot per call via `persistence.read(id)` and yields events with `seq >= fromSeq`, in stored order. It performs no locking and does not cache across calls. A persistence error propagates unchanged.
- `flush()`: `closed` → `closed`; otherwise `await writer.flush()`.
- `close()`: if `#closePromise` exists return it. Set `closed = true` synchronously, then `#closePromise = writer.close()`. Do not call `writer.flush()`: every accepted `append` has already written and fsynced, and a never-appended session must not be materialized by closing it (plan 03's writer close leaves no file). A second `close()` returns the same promise; a release error rejects and is retained.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-stream.spec.ts`

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session/src/session.ts packages/session/dsh-invest-executor-session/tests/session-stream.spec.ts
git commit -m "feat(executor): replay and close executor session"
```

---

### Task 4: Session state machine

**Files:**
- Create: `packages/session/dsh-invest-executor-session/src/state.ts`
- Modify: `packages/session/dsh-invest-executor-session/src/session.ts`
- Modify: `packages/session/dsh-invest-executor-session/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/state.spec.ts`

**Interfaces:**
- Consumes: `ExecutorEventType`, `ExecutorEvent`, `SessionLifecycleError`.
- Produces:
  - `type ExecutorSessionState = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed'`
  - `const EXECUTOR_SESSION_TRANSITIONS: Readonly<Record<ExecutorSessionState, readonly ExecutorSessionState[]>>`
  - `stateAfter(state: ExecutorSessionState, type: ExecutorEventType): ExecutorSessionState | undefined`
  - `reduceExecutorSessionState(events: readonly ExecutorEvent[]): ExecutorSessionState`
  - `ExecutorSessionHandle.state: ExecutorSessionState`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';
import { reduceExecutorSessionState, stateAfter } from '../src/state.ts';

const ev = (seq: number, type: ExecutorEvent['type']): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data: {},
});

test('maps the six state events and rejects illegal transitions', () => {
  expect(stateAfter('created', 'session/running')).toBe('running');
  expect(stateAfter('running', 'session/paused')).toBe('paused');
  expect(stateAfter('running', 'session/interrupted')).toBe('interrupted');
  expect(stateAfter('interrupted', 'session/running')).toBe('running');
  expect(stateAfter('stopped', 'session/running')).toBeUndefined();
  expect(stateAfter('created', 'session/paused')).toBeUndefined();
  expect(stateAfter('created', 'session/policy')).toBeUndefined();
});

test('reduces a log and throws on an illegal stored transition', () => {
  expect(reduceExecutorSessionState([
    ev(1, 'session/created'), ev(2, 'session/running'), ev(3, 'session/paused'),
  ])).toBe('paused');
  expect(() => reduceExecutorSessionState([
    ev(1, 'session/stopped'), ev(2, 'session/running'),
  ])).toThrow('invalid-transition');
});

test('the handle rejects an illegal transition without persisting it', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  await handle.append([ev(1, 'session/stopped')]);
  expect(handle.state).toBe('stopped');
  await expect(handle.append([ev(2, 'session/running')])).rejects.toMatchObject({
    code: 'invalid-transition',
  });
  expect((await persistence.read('es_1')).map((event) => event.type)).toEqual(['session/stopped']);
  await handle.close();
});

test('open restores the state from the persisted log', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence });
  await handle.append([ev(1, 'session/created'), ev(2, 'session/running')]);
  await handle.close();
  const reopened = await openExecutorSession({ executorSessionId: 'es_2', persistence });
  expect(reopened.state).toBe('running');
  await reopened.close();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/state.spec.ts`

Expected: FAIL — cannot resolve `../src/state.ts`.

- [ ] **Step 3: Implement the state machine**

`state.ts`:

```ts
export type ExecutorSessionState = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed';

export const EXECUTOR_SESSION_TRANSITIONS: Readonly<Record<ExecutorSessionState, readonly ExecutorSessionState[]>> = {
  created: ['created', 'running', 'stopped', 'failed'],
  running: ['running', 'paused', 'interrupted', 'stopped', 'failed'],
  paused: ['running', 'stopped', 'failed'],
  interrupted: ['running', 'stopped', 'failed'],
  failed: ['stopped'],
  stopped: [],
};
```

- `stateAfter(state, type)`: map `session/created → created`, `session/running → running`, `session/paused → paused`, `session/stopped → stopped`, `session/interrupted → interrupted`, `session/failed → failed`; every other type (including `session/policy`) returns `undefined`. If the target is not in `EXECUTOR_SESSION_TRANSITIONS[state]`, return `undefined`.
- `reduceExecutorSessionState(events)`: start at `'created'`; for each event whose type is one of the six state events, compute `stateAfter`; if `undefined`, throw `SessionLifecycleError('invalid-transition', ...)` naming the seq; otherwise adopt it. Non-state events (including `session/policy`) leave the state unchanged. Return the final state.
- A private `isSessionStateEvent(type)` helper (or a `Record` lookup) distinguishes the six from `session/policy`.

In `session.ts`:
- The handle's `state` getter returns a private field, initially `'created'`, updated in `append` after validation and a successful write. Narrow the interface's `readonly state` from `string` to `ExecutorSessionState`.
- Inside the append queue, before persistence: clone the current state, apply `stateAfter` for each event in the batch; an undefined target for a state event throws `invalid-transition` and no write happens.
- `open` sets `state = reduceExecutorSessionState(events)` after the sequence check, inside the same `try` that releases the writer on failure; an illegal stored transition is mapped to `SessionLifecycleError('invalid-transition')` and the writer is closed before rethrowing.

Append `export * from './state.ts';` to `src/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/state.spec.ts`

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session/src/state.ts packages/session/dsh-invest-executor-session/src/session.ts packages/session/dsh-invest-executor-session/src/index.ts packages/session/dsh-invest-executor-session/tests/state.spec.ts
git commit -m "feat(executor): track executor session state"
```

---

### Task 5: Reopen, replay, and the empty lifecycle

**Files:**
- Modify: `packages/session/dsh-invest-executor-session/src/session.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/recovery.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–4.
- Produces: the reopen/replay guarantees the API and UI plans rely on.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown = {}): ExecutorEvent => ({
  seq, time: 1762596180000 + seq, type, data,
});
const call = (seq: number, target: ActionTarget): ExecutorEvent => ev(seq, 'action/call', {
  actionId: `a${seq}`, name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});

test('reopen continues from the persisted tail and replays identical payloads', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_1'), persistence });
  const batch = [
    ev(1, 'session/created'),
    call(2, { kind: 'compose' }),
    ev(3, 'title/title', { text: '执行会话 · binance/perp · paper', source: 'auto' }),
  ];
  await handle.append(batch);
  await handle.flush();
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(reopened.lastSeq).toBe(3);
  const replayed: ExecutorEvent[] = [];
  for await (const event of reopened.events()) replayed.push(event);
  expect(replayed).toEqual(batch);

  await reopened.append([ev(4, 'session/running')]);
  expect(reopened.state).toBe('running');
  await reopened.close();

  const again = await openExecutorSession({ executorSessionId: 'es_1', persistence });
  expect(again.lastSeq).toBe(4);
  expect(again.state).toBe('running');
  await again.close();
});

test('close before any append leaves an empty log and no invented event', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_2'), persistence });
  await handle.close();
  expect(handle.lastSeq).toBe(0);
  expect(await persistence.read('es_2')).toEqual([]);

  const reopened = await openExecutorSession({ executorSessionId: 'es_2', persistence });
  expect(reopened.lastSeq).toBe(0);
  expect(reopened.state).toBe('created');
  const replayed: ExecutorEvent[] = [];
  for await (const event of reopened.events()) replayed.push(event);
  expect(replayed).toEqual([]);
  await reopened.close();
});

test('a second open while a writer is active rejects and succeeds after close', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: sampleHeader('es_3'), persistence });
  await handle.append([ev(1, 'session/created')]);
  await handle.close();

  const reopened = await openExecutorSession({ executorSessionId: 'es_3', persistence });
  await expect(
    openExecutorSession({ executorSessionId: 'es_3', persistence }),
  ).rejects.toMatchObject({ code: 'duplicate' });
  await reopened.close();
  await expect(
    openExecutorSession({ executorSessionId: 'es_3', persistence }),
  ).resolves.toBeDefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/recovery.spec.ts`

Expected: FAIL — replay order, state restoration, or the empty lifecycle is incomplete.

- [ ] **Step 3: Fix the handle, not the test**

The expected shape is already implemented by Tasks 1–4; this task closes the gaps the lifecycle tests expose. The two common defects are: `open` setting `lastSeq` from the batch length instead of the last event's `seq`, and `close` appending a synthetic `session/stopped`. Neither is acceptable: `lastSeq` is the persisted tail, and `close` writes no event.

- [ ] **Step 4: Run the full package checks**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run`

Expected: PASS (20 tests across five files: 4 session + 5 append + 4 stream + 4 state + 3 recovery).

Run: `pnpm --filter dsh-invest-executor-session run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session
git commit -m "feat(executor): complete executor session lifecycle"
```
