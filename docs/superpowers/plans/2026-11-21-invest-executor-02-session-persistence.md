# Executor Session Persistence Interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define the backend-neutral executor-session persistence seam and an in-memory implementation used by tests and adapters.

**Architecture:** The package owns only the writer/handle contract and error vocabulary. It does not know JSONL, paths, locks, or DSH session formats. A later JSONL package implements the same interface.

**Tech Stack:** TypeScript 7, Vitest 3, Node built-ins only.

**Spec:** `docs/invest/index.html` §08.4/§09.

## Global Constraints

- One writer per executor session; `append` is best-effort until `flush` resolves.
- `create(header)` may materialize lazily; `open(id)` returns an existing writer or fails `not-found`.
- `close` is idempotent; appends after close reject `closed`.
- No backend implementation, fs path, lock, or JSONL knowledge in this package.
- No secret material is accepted or returned.
- Session IDs are opaque strings; the backend owns encoding.

## Review Focus

- Opening a missing session returns `not-found`, not an empty new session.
- A writer after `close` must reject; a second `close` must resolve.
- A failed `flush` must preserve the writer and allow retry; it must not pretend success.
- Listing must not require opening every session's writer.
- A concurrent `open(id)` must not create a second writer silently.

---

### Task 1: Persistence contract and errors

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence/src/contract.ts`
- Create: `packages/session/dsh-invest-executor-session-persistence/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/contract.spec.ts`

**Interfaces:**
- Produces:
  - `class PersistenceError extends Error { code: 'not-found' | 'closed' | 'duplicate' | 'io' }`
  - `interface ExecutorSessionSummary { executorSessionId: string; createdAt: number; lastSeq: number }`
  - `interface ExecutorSessionWriter { readonly executorSessionId: string; append(events: readonly ExecutorEvent[]): Promise<void>; flush(): Promise<void>; close(): Promise<void> }`
  - `interface ExecutorSessionPersistence { create(header: ExecutorSessionHeader): Promise<ExecutorSessionWriter>; open(executorSessionId: string): Promise<ExecutorSessionWriter>; list(): Promise<readonly ExecutorSessionSummary[]>; read(executorSessionId: string): Promise<readonly ExecutorEvent[]> }`
  - Imports `ExecutorEvent`, `ExecutorSessionHeader` from `dsh-invest-executor-session-format`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { PersistenceError } from '../src/contract.ts';

it('carries a closed error code', () => {
  const error = new PersistenceError('closed');
  expect(error.code).toBe('closed');
  expect(error).toBeInstanceOf(Error);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the contract**

Keep the interface backend-neutral. Add `code` as a public readonly property; map unknown backend errors to `io` in adapters, never in the contract.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/contract.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence
git commit -m "feat(executor): define session persistence contract"
```

---

### Task 2: In-memory persistence for tests

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence/src/memory.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence/tests/memory.spec.ts`

**Interfaces:**
- Produces: `createMemoryExecutorSessionPersistence(): ExecutorSessionPersistence`
- `create` rejects `duplicate`; `open` rejects `not-found`; `append` copies events; `flush` resolves; `close` makes later `append` reject `closed`; `list` returns summaries without opening writers.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';

it('creates, appends, flushes, lists, and rejects after close', async () => {
  const p = createMemoryExecutorSessionPersistence();
  const header = { type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent', compose: { executors: [{ executorId: 'e', pluginId: 'p', kind: 'k', mode: 'paper', accountId: 'a', venue: 'v', accountRef: 'vault:r' }] }, risk: { mode: 'human-approval', limits: {} } } as const;
  const w = await p.create(header);
  await w.append([{ seq: 1, time: 1, type: 'session/created', data: {} }]);
  await w.flush();
  expect(await p.list()).toEqual([{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 1 }]);
  await w.close();
  await expect(w.append([])).rejects.toMatchObject({ code: 'closed' });
  expect((await p.read('es_1')).map((e) => e.seq)).toEqual([1]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the memory adapter**

Store `Map<string, { header; events: ExecutorEvent[]; open: boolean }>` and one writer per open id. `append` validates `seq` strictly increases against the stored tail; a gap throws `duplicate` (the only sequence error code in this package). Do not mutate the input array.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence exec vitest run tests/memory.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence/src/memory.ts packages/session/dsh-invest-executor-session-persistence/tests/memory.spec.ts
git commit -m "feat(executor): add in-memory persistence adapter"
```
