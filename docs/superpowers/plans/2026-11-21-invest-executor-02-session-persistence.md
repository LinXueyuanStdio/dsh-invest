# Executor Session Persistence Interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define the backend-neutral executor-session persistence seam, a strict error vocabulary, an in-memory implementation, and a shared contract suite that every backend (including the JSONL backend in plan 03) must pass.

**Architecture:** This package owns only the writer/handle contract, the error vocabulary, the in-memory adapter, and a reusable test suite under the `./testing` subpath. It knows nothing about JSONL, paths, locks, generations, or the DSH agent-session format. A writer is the single in-process owner of one session; `append` is visible to readers immediately but only `flush` is a durability barrier. The writer exposes its validated `header`, so plan 04 can reopen a session without a second `header()` method on the store.

**Tech Stack:** TypeScript 7.0.2, Vitest 3.2.4. The runtime code has no I/O.

**Spec:** `docs/invest/index.html` §08.4 / §09 / §09.1.

## Global Constraints

- One writer per executor session per store instance. `create` on an existing id rejects `duplicate`; `open` on a missing id rejects `not-found`; a second `open` while a writer is alive rejects `duplicate`.
- `create(header)` may materialize lazily; the in-memory adapter stores the header immediately, the JSONL adapter writes nothing until `append`/`flush`.
- `append` is best-effort until `flush` resolves; `flush` is the durability barrier and must never resolve after a failed write without rejecting.
- `close` is idempotent; every later `append`/`flush` on that writer rejects `closed`; `read`/`list` never open a writer.
- Error codes are closed: `'not-found' | 'closed' | 'duplicate' | 'io'`. `duplicate` covers both "create on an existing id" and "append a non-contiguous seq" (the seam has one code for both; plan 04 maps the second to its own `sequence` code).
- No fs path, lock, JSONL, or generation knowledge in this package. No secret material is accepted or returned.
- Session ids are opaque strings; the backend owns encoding. The in-memory adapter must not interpret them.
- `read` and `list` return detached data: mutating a caller's input array or a returned event must not change stored state.
- The package has one workspace dependency, `dsh-invest-executor-session-format` (`workspace:*`), used for the header/event types and for validating the header in `sampleHeader`.
- `ExecutorSessionHeader.clock: ExecutorSessionClock` is required (`{ schedule: ClockSchedule }`). `sampleHeader` supplies `clock: { schedule: { kind: 'every', everyMs: 60_000 } }`; a `version: 1` header that lacks `clock` is rejected by `parseExecutorSessionHeader` as `invalid-header`. There is no pre-clock header version to migrate, and persistence performs neither a migration nor a default — the only creation-time default is plan 01's `resolveSessionClock`, which runs in the header builder before `create`.

## Review Focus

- Opening a missing session returns `not-found` and does not create an empty one.
- A writer after `close` rejects; a second `close` resolves; `read`/`list` still work after the writer closed.
- A non-contiguous append rejects `duplicate` before any event becomes readable, and the next contiguous batch still succeeds.
- A failed `flush` must preserve the writer and allow retry; the in-memory adapter never fails, so the shared suite pins only that `flush` rejects instead of pretending success, and plan 03 pins the retry path with a real I/O failure.
- `create` and `open` both return a writer whose `header` equals the stored header; a caller must not need `read` to obtain `createdAt`.
- Mutating the batch passed to `append`, or an event returned by `read`, must not mutate the store.

---

## File Structure

| Path | Create / Modify | Responsibility | Public surface |
|---|---|---|---|
| `packages/session/dsh-invest-executor-session-persistence/package.json` | modify | Add the format workspace dependency, the `./testing` export, keep the scaffolded scripts | `.` → `src/index.ts`; `./testing` → `src/testing.ts` |
| `.../src/contract.ts` | create | Writer/store interfaces and `PersistenceError` | `PersistenceError`, `PersistenceErrorCode`, `ExecutorSessionSummary`, `ExecutorSessionWriter`, `ExecutorSessionPersistence` |
| `.../src/memory.ts` | create | In-memory store and writer | `createMemoryExecutorSessionPersistence` |
| `.../src/testing.ts` | create (Task 2, extended in Task 4) | `sampleHeader` fixture and the shared contract suite | `sampleHeader`, `ExecutorSessionPersistenceContractHarness`, `describeExecutorSessionPersistenceContract` |
| `.../src/index.ts` | modify (replace placeholder) | Package entry | re-exports `contract.ts` and `memory.ts` only; never `testing.ts` |
| `.../tests/contract.spec.ts` | create | Task 1 tests | — |
| `.../tests/memory.spec.ts` | create | Task 2 tests | — |
| `.../tests/memory-writer.spec.ts` | create | Task 3 tests | — |
| `.../tests/contract-suite.spec.ts` | create | Runs the shared suite against the memory adapter | — |

Dependency direction: `persistence → format` (types + `parseExecutorSessionHeader` in the fixture). `memory.ts` imports `contract.ts` and the format types only. `testing.ts` imports `vitest` at module scope; it is reachable only through `./testing` and must never be imported by `index.ts` or by production code.

---

### Task 1: Contract, errors, and package dependency

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence/src/contract.ts`
- Create: `packages/session/dsh-invest-executor-session-persistence/src/index.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence/package.json`
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/contract.spec.ts`

**Interfaces:**
- Consumes: `ExecutorEvent`, `ExecutorSessionHeader` from `dsh-invest-executor-session-format` (type-only imports).
- Produces:
  - `type PersistenceErrorCode = 'not-found' | 'closed' | 'duplicate' | 'io'`
  - `class PersistenceError extends Error { readonly code: PersistenceErrorCode; constructor(code: PersistenceErrorCode, detail?: string, options?: { cause?: unknown }) }`
  - `interface ExecutorSessionSummary { executorSessionId: string; createdAt: number; lastSeq: number }`
  - `interface ExecutorSessionWriter { readonly executorSessionId: string; readonly header: ExecutorSessionHeader; append(events: readonly ExecutorEvent[]): Promise<void>; flush(): Promise<void>; close(): Promise<void> }`
  - `interface ExecutorSessionPersistence { create(header: ExecutorSessionHeader): Promise<ExecutorSessionWriter>; open(executorSessionId: string): Promise<ExecutorSessionWriter>; list(): Promise<readonly ExecutorSessionSummary[]>; read(executorSessionId: string): Promise<readonly ExecutorEvent[]> }`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { PersistenceError } from '../src/contract.ts';

test('carries a closed error code and a code-prefixed message', () => {
  const error = new PersistenceError('closed');
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('PersistenceError');
  expect(error.code).toBe('closed');
  expect(error.message).toBe('closed');

  const detailed = new PersistenceError('io', 'disk full');
  expect(detailed.message).toBe('io: disk full');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract.spec.ts`

Expected: FAIL — cannot resolve `../src/contract.ts`.

- [ ] **Step 3: Implement `contract.ts` and add the workspace dependency**

`PersistenceError` sets `this.name = 'PersistenceError'`, `this.code = code`, and `super(detail ? \`${code}: ${detail}\` : code, options)`.

`contract.ts` imports only types:

```ts
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
```

`src/index.ts` is:

```ts
export * from './contract.ts';
```

(`export * from './memory.ts';` is added by Task 2, when that file exists.)

In `package.json`, add:

```json
"dependencies": { "dsh-invest-executor-session-format": "workspace:*" }
```

and the subpath (the file exists after Task 2; the export is harmless before that):

```json
"./testing": { "types": "./src/testing.ts", "import": "./src/testing.ts" }
```

inside `exports`. Then run `pnpm install` at the repository root and confirm `pnpm-lock.yaml` gains the dependency edge under the `packages/session/dsh-invest-executor-session-persistence` importer.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract.spec.ts`

Expected: PASS (1 test).

Run: `pnpm --filter dsh-invest-executor-session-persistence run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence/package.json packages/session/dsh-invest-executor-session-persistence/src/contract.ts packages/session/dsh-invest-executor-session-persistence/src/index.ts packages/session/dsh-invest-executor-session-persistence/tests/contract.spec.ts pnpm-lock.yaml
git commit -m "feat(executor): define session persistence contract"
```

---

### Task 2: In-memory create, open, list, and read

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence/src/memory.ts`
- Create: `packages/session/dsh-invest-executor-session-persistence/src/testing.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/memory.spec.ts`

**Interfaces:**
- Consumes: `ExecutorSessionPersistence`, `PersistenceError`, `ExecutorSessionHeader`, `ExecutorEvent`.
- Produces:
  - `createMemoryExecutorSessionPersistence(): ExecutorSessionPersistence`
  - `sampleHeader(executorSessionId?: string, createdAt?: number): ExecutorSessionHeader` — a valid one-executor header, including the required `clock` schedule, used by every persistence test in plans 02–04.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { sampleHeader } from '../src/testing.ts';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';

test('create stores the header and an empty log; list reports lastSeq 0', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const header = sampleHeader('es_1');
  const writer = await persistence.create(header);
  expect(writer.executorSessionId).toBe('es_1');
  expect(writer.header).toEqual(header);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: header.createdAt, lastSeq: 0 },
  ]);
  expect(await persistence.read('es_1')).toEqual([]);
});

test('create rejects a duplicate id and keeps the original', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const first = await persistence.create(sampleHeader('es_1'));
  await expect(persistence.create(sampleHeader('es_1'))).rejects.toMatchObject({ code: 'duplicate' });
  expect(await persistence.list()).toHaveLength(1);
  await first.close();
});

test('open rejects a missing session without creating one', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
  expect(await persistence.list()).toEqual([]);
});

test('open rejects while a writer is active and succeeds after close', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await expect(persistence.open('es_1')).rejects.toMatchObject({ code: 'duplicate' });
  await writer.close();
  const reopened = await persistence.open('es_1');
  expect(reopened.header.executorSessionId).toBe('es_1');
  await reopened.close();
});

test('read and list do not acquire the writer', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([{ seq: 1, time: 1762596180001, type: 'session/created', data: {} }]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: sampleHeader('es_1').createdAt, lastSeq: 1 },
  ]);
  await writer.close();
});

test('read rejects a missing session', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  await expect(persistence.read('missing')).rejects.toMatchObject({ code: 'not-found' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory.spec.ts`

Expected: FAIL — cannot resolve `../src/testing.ts` / `../src/memory.ts`.

- [ ] **Step 3: Implement the store and the fixture**

`memory.ts` keeps:

```ts
interface StoredSession {
  header: ExecutorSessionHeader;
  events: ExecutorEvent[];
  writerOpen: boolean;
}
const sessions = new Map<string, StoredSession>();
```

- `create(header)`: reject `duplicate` if the id exists; store a detached clone of `header` (the header is already frozen, but clone anyway) and `events: []`, `writerOpen: true`; return `makeWriter(id, true)`.
- `open(id)`: `not-found` if absent; `duplicate` if `writerOpen`; set `writerOpen = true`; return `makeWriter(id, false)`.
- `list()`: map entries to `{ executorSessionId, createdAt: header.createdAt, lastSeq: events.at(-1)?.seq ?? 0 }`, sorted by `createdAt` then id; do not touch `writerOpen`.
- `read(id)`: `not-found` if absent; return a detached clone of `events` (array + each event). Do not touch `writerOpen`.
- `makeWriter` returns an object with closure state:
  - `executorSessionId`, `header` (the stored header);
  - `append(events)`: reject `closed` if closed; validate continuity against stored tail (`events[0]?.seq === lastSeq + 1`, then `+1` each) and reject `duplicate` on any gap or duplicate; reject non-array input as `duplicate`? No — the call site is typed; treat an empty array as a no-op and do not change state. Clone each event into the store with `structuredClone` and append; input array must not be mutated.
  - `flush()`: reject `closed`; resolve otherwise (in-memory durability is immediate).
  - `close()`: if already closed resolve; else set `closed = true`, `stored.writerOpen = false`.
- `create`/`open` on the stored object set `writerOpen`; a closed writer must never resurrect it.

`testing.ts` (Task 2 version):

```ts
import { parseExecutorSessionHeader, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

export function sampleHeader(executorSessionId = 'es_1', createdAt = 1762596180000): ExecutorSessionHeader {
  return parseExecutorSessionHeader({
    type: 'executor-session',
    version: 1,
    executorSessionId,
    createdAt,
    origin: 'human',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: { executors: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      accountId: 'acc-1',
      venue: 'binance',
      accountRef: 'vault:binance-paper-01',
    }] },
    risk: { mode: 'human-approval', limits: {} },
  });
}
```

`clock` is not decoration: `parseExecutorSessionHeader` validates `clock.schedule` strictly, so the fixture would throw `invalid-header` without it. The literal uses plan 01's default creation shape (`every 60_000`), but this package passes the header straight to the parser and never calls `resolveSessionClock` — the fixture is already resolved.

- [ ] **Step 4: Re-export, run test to verify it passes**

Append to `src/index.ts`:

```ts
export * from './memory.ts';
```

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory.spec.ts`

Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence/src/memory.ts packages/session/dsh-invest-executor-session-persistence/src/testing.ts packages/session/dsh-invest-executor-session-persistence/tests/memory.spec.ts
git commit -m "feat(executor): add in-memory persistence adapter"
```

---

### Task 3: Writer sequencing, copying, and close semantics

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-persistence/src/memory.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/memory-writer.spec.ts`

**Interfaces:**
- Consumes: Task 2's store.
- Produces: the full writer behaviour pinned by the shared suite in Task 4.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';
import { sampleHeader } from '../src/testing.ts';

const ev = (seq: number): ExecutorEvent => ({ seq, time: 1762596180000 + seq, type: 'order/ack', data: {} });

test('append rejects gaps and duplicates, then accepts the contiguous batch', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1), ev(2)]);
  await expect(writer.append([ev(4)])).rejects.toMatchObject({ code: 'duplicate' });
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'duplicate' });
  expect(await persistence.read('es_1')).toHaveLength(2);
  await writer.append([ev(3)]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2, 3]);
  await writer.close();
});

test('append copies the batch and read returns detached events', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  const data = { qty: 1 };
  const batch = [{ ...ev(1), data }];
  await writer.append(batch);
  data.qty = 2;
  const [stored] = await persistence.read('es_1');
  expect(stored?.data).toEqual({ qty: 1 });
  (stored as { data: { qty: number } }).data.qty = 3;
  expect((await persistence.read('es_1'))[0]?.data).toEqual({ qty: 1 });
  await writer.close();
});

test('flush resolves, including for an empty batch', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([]);
  await writer.flush();
  await writer.flush();
  expect(await persistence.read('es_1')).toEqual([]);
  await writer.close();
});

test('close is idempotent and every later write rejects closed', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1)]);
  await writer.close();
  await writer.close();
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.append([])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
});

test('reopening continues from the stored tail', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const writer = await persistence.create(sampleHeader('es_1'));
  await writer.append([ev(1)]);
  await writer.close();
  const reopened = await persistence.open('es_1');
  await reopened.append([ev(2)]);
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
  await reopened.close();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory-writer.spec.ts`

Expected: FAIL — at least the gap/copy/close assertions fail against the Task 2 stub (`append` not validating, or `close` not rejecting).

- [ ] **Step 3: Implement the writer semantics**

Add a per-writer `closed` boolean and a `lastSeq` derived from the stored tail at writer creation. Implement (this is the decision-complete list, not the body):

- `append(events)`: if `closed` → `PersistenceError('closed')`; if `events.length === 0` → resolve, no state change; compute `expected = lastSeq + 1`; for each event in order require `event.seq === expected`, incrementing `expected`, else `PersistenceError('duplicate', 'expected seq ...')`; only after the whole batch validates, `structuredClone` each event into `stored.events` and set `lastSeq` to the last seq.
- `flush()`: `closed` → `closed`; otherwise resolve. Do not invent a failure path in memory.
- `close()`: already closed → resolve; otherwise set closed, release `writerOpen`.
- `open` and `create` must compute `lastSeq` from `stored.events.at(-1)?.seq ?? 0`, never from zero.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory-writer.spec.ts`

Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence/src/memory.ts packages/session/dsh-invest-executor-session-persistence/tests/memory-writer.spec.ts
git commit -m "feat(executor): enforce session writer sequencing and close"
```

---

### Task 4: Shared persistence contract suite

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-persistence/src/testing.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence/package.json` (confirm the `./testing` export added in Task 1)
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/contract-suite.spec.ts`

**Interfaces:**
- Consumes: `ExecutorSessionPersistence`, `sampleHeader`.
- Produces:
  - `interface ExecutorSessionPersistenceContractHarness { readonly label: string; setup(): Promise<{ persistence: ExecutorSessionPersistence; dispose(): Promise<void> }> }`
  - `describeExecutorSessionPersistenceContract(harness: ExecutorSessionPersistenceContractHarness): void`

- [ ] **Step 1: Write the failing test**

```ts
import { describeExecutorSessionPersistenceContract } from '../src/testing.ts';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';

describeExecutorSessionPersistenceContract({
  label: 'memory',
  setup: async () => ({
    persistence: createMemoryExecutorSessionPersistence(),
    dispose: async () => {},
  }),
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract-suite.spec.ts`

Expected: FAIL — `describeExecutorSessionPersistenceContract is not a function` (or the import is undefined).

- [ ] **Step 3: Implement the suite in `testing.ts`**

The block below is the complete final `testing.ts`: replace the Task 2 version with it (it keeps `sampleHeader` — including the required `clock` field — and adds the harness/suite). Use `beforeEach`/`afterEach` to call `setup()`/`dispose()` once per test, and register exactly these eight tests (names are part of the contract; plan 03 reuses the file unchanged):

```ts
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parseExecutorSessionHeader, type ExecutorEvent, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistence } from './contract.ts';

export function sampleHeader(executorSessionId = 'es_1', createdAt = 1762596180000): ExecutorSessionHeader {
  return parseExecutorSessionHeader({
    type: 'executor-session',
    version: 1,
    executorSessionId,
    createdAt,
    origin: 'human',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: { executors: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      accountId: 'acc-1',
      venue: 'binance',
      accountRef: 'vault:binance-paper-01',
    }] },
    risk: { mode: 'human-approval', limits: {} },
  });
}

export interface ExecutorSessionPersistenceContractHarness {
  readonly label: string;
  setup(): Promise<{ persistence: ExecutorSessionPersistence; dispose(): Promise<void> }>;
}

const ev = (seq: number): ExecutorEvent => ({ seq, time: 1762596180000 + seq, type: 'order/ack', data: {} });

export function describeExecutorSessionPersistenceContract(
  harness: ExecutorSessionPersistenceContractHarness,
): void {
  describe(`ExecutorSessionPersistence contract: ${harness.label}`, () => {
    let persistence: ExecutorSessionPersistence;
    let dispose: () => Promise<void>;

    beforeEach(async () => {
      const created = await harness.setup();
      persistence = created.persistence;
      dispose = created.dispose;
    });

    afterEach(async () => {
      await dispose();
    });

    test('creates, appends, flushes, reads and lists', async () => {
      const header = sampleHeader('es_1');
      const writer = await persistence.create(header);
      await writer.append([ev(1), ev(2)]);
      await writer.flush();
      expect(await persistence.list()).toEqual([
        { executorSessionId: 'es_1', createdAt: header.createdAt, lastSeq: 2 },
      ]);
      expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
      await writer.close();
    });

    test('create rejects a duplicate id', async () => {
      await persistence.create(sampleHeader('es_1'));
      await expect(persistence.create(sampleHeader('es_1'))).rejects.toMatchObject({
        code: 'duplicate',
      });
    });

    test('open rejects a missing session', async () => {
      await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
      expect(await persistence.list()).toEqual([]);
    });

    test('one writer per session', async () => {
      const writer = await persistence.create(sampleHeader('es_1'));
      await writer.append([ev(1)]);
      await expect(persistence.open('es_1')).rejects.toMatchObject({ code: 'duplicate' });
      await writer.close();
      const reopened = await persistence.open('es_1');
      await reopened.append([ev(2)]);
      expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
      await reopened.close();
    });

    test('append is contiguous', async () => {
      const writer = await persistence.create(sampleHeader('es_1'));
      await writer.append([ev(1)]);
      await expect(writer.append([ev(3)])).rejects.toMatchObject({ code: 'duplicate' });
      expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
      await writer.append([ev(2)]);
      expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1, 2]);
      await writer.close();
    });

    test('append does not alias the caller', async () => {
      const writer = await persistence.create(sampleHeader('es_1'));
      const data = { qty: 1 };
      await writer.append([{ ...ev(1), data }]);
      data.qty = 2;
      const [stored] = await persistence.read('es_1');
      expect(stored?.data).toEqual({ qty: 1 });
      (stored as { data: { qty: number } }).data.qty = 3;
      expect((await persistence.read('es_1'))[0]?.data).toEqual({ qty: 1 });
      await writer.close();
    });

    test('close is idempotent and writes reject afterwards', async () => {
      const writer = await persistence.create(sampleHeader('es_2'));
      await writer.append([ev(1)]);
      await writer.close();
      await writer.close();
      await expect(writer.append([])).rejects.toMatchObject({ code: 'closed' });
      await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });
      expect((await persistence.read('es_2')).map((event) => event.seq)).toEqual([1]);
      expect(await persistence.list()).toHaveLength(1);
    });

    test('reopen continues the sequence', async () => {
      const writer = await persistence.create(sampleHeader('es_3'));
      await writer.append([ev(1)]);
      await writer.close();
      const reopened = await persistence.open('es_3');
      await reopened.append([ev(2)]);
      expect((await persistence.read('es_3')).map((event) => event.seq)).toEqual([1, 2]);
      await reopened.close();
    });
  });
}
```

The `append(ev(1))` before `open` in "one writer per session" is required: an unmaterialized JSONL session has no file, so `open` on it is `not-found`, not `duplicate`.

`sampleHeader` in this final file keeps the `clock` added in Task 2, so the shared suite always exercises a fully valid header. The suite's assertions stay about persistence (sequence, copying, close, reopen); no test asserts clock behaviour, and no persistence code reads `header.clock`.

- [ ] **Step 4: Run the suite and the package's full checks**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract-suite.spec.ts`

Expected: PASS (8 tests).

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run`

Expected: PASS (20 tests across four files: 1 contract + 6 memory + 5 writer + 8 suite).

Run: `pnpm --filter dsh-invest-executor-session-persistence run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence
git commit -m "feat(executor): add reusable session persistence contract suite"
```
