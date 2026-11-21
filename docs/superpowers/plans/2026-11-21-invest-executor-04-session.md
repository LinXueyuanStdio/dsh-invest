# Executor Session Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide the executor-session handle that binds an immutable header to a persistence writer, sequences events, and exposes a replayable event stream.

**Architecture:** The session is a thin lifecycle wrapper over `ExecutorSessionPersistence`. It owns the `seq` counter, validates events against the header's fixed executor set, and never writes a second file. It does not drive the loop or project state.

**Tech Stack:** TypeScript 7, Vitest 3, the format and persistence packages.

**Spec:** `docs/invest/index.html` §03/§08/§09.

## Global Constraints

- `ExecutorSession` and `ComposeExecutor` are 1:1; this package creates the record, not the driver.
- Header is immutable; no title/status/link mutation on the header.
- One writer per session; `append` accepts only increasing `seq`.
- `link/agent` is an event, not a header field; `title` is an event.
- `close` flushes before releasing the writer; `close` is idempotent.
- No session sidecars; no agent-session format reuse.

## Review Focus

- Appending an event with `seq` not equal to `lastSeq + 1` must reject before touching persistence.
- An event targeting an executor/account not in the header must reject.
- `close` before any append must not create a file (lazy materialization).
- Reopening an existing session must continue from the persisted last seq, not zero.
- Replaying events must return the same order and payloads after reopen.

---

### Task 1: Create and open a session handle

**Files:**
- Create: `packages/session/dsh-invest-executor-session/src/session.ts`
- Create: `packages/session/dsh-invest-executor-session/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/session.spec.ts`

**Interfaces:**
- Produces:
  - `interface ExecutorSessionHandle { readonly id: string; readonly header: ExecutorSessionHeader; readonly lastSeq: number; append(events: readonly ExecutorEvent[]): Promise<void>; flush(): Promise<void>; close(): Promise<void>; events(): AsyncIterable<ExecutorEvent> }`
  - `createExecutorSession(options: { header: ExecutorSessionHeader; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>`
  - `openExecutorSession(options: { executorSessionId: string; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>`
  - `SessionLifecycleError` codes: `invalid-header`, `not-found`, `sequence`, `foreign-target`, `closed`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createExecutorSession, openExecutorSession } from '../src/session.ts';

it('creates, appends, closes, and reopens at the persisted seq', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const h = await createExecutorSession({ header, persistence });
  await h.append([{ seq: 1, time: 1, type: 'session/created', data: {} }]);
  await h.close();
  const reopened = await openExecutorSession({ executorSessionId: header.executorSessionId, persistence });
  expect(reopened.lastSeq).toBe(1);
  await expect(reopened.append([{ seq: 3, time: 2, type: 'title/title', data: {} }])).rejects.toMatchObject({ code: 'sequence' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement create/open**

`create` validates the header via the format package and calls `persistence.create`; if it fails, propagate `duplicate`. `open` calls `persistence.open`, reads all events, sets `lastSeq`; it does not append `session/created` again. `append` validates `seq` and every target against `header.compose.executors`; a compose target is always allowed.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session
git commit -m "feat(executor): add executor session lifecycle handle"
```

---

### Task 2: Event stream and close semantics

**Files:**
- Modify: `packages/session/dsh-invest-executor-session/src/session.ts`
- Test: `packages/session/dsh-invest-executor-session/tests/session-stream.spec.ts`

**Interfaces:**
- `events()` yields persisted events in order, then stops at the current tail; a later `events()` call after appends yields the new tail from the beginning unless the caller uses `fromSeq`.
- Add `events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>`.
- `close()` flushes, closes the writer, and is idempotent; subsequent `append` rejects `closed`.

- [ ] **Step 1: Write the failing test**

```ts
it('replays from a sequence and rejects after close', async () => {
  const h = await createExecutorSession({ header, persistence });
  await h.append([{ seq: 1, time: 1, type: 'session/created', data: {} }, { seq: 2, time: 2, type: 'title/title', data: { text: 'x', source: 'auto' } }]);
  const seqs = [];
  for await (const e of h.events({ fromSeq: 2 })) seqs.push(e.seq);
  expect(seqs).toEqual([2]);
  await h.close();
  await expect(h.append([])).rejects.toMatchObject({ code: 'closed' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-stream.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the stream**

Read from the persistence snapshot once per `events()` call; `fromSeq` is inclusive. Do not hold a lock across iteration. `close` sets a closed flag before awaiting flush so concurrent appends fail deterministically.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session exec vitest run tests/session-stream.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session/src/session.ts packages/session/dsh-invest-executor-session/tests/session-stream.spec.ts
git commit -m "feat(executor): replay and close executor session"
```
