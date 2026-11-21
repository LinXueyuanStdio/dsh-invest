# Executor Session JSONL Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the executor-session persistence contract with one append-only JSONL file per session, a lock, fsync-on-flush, generation selection, and torn-tail recovery.

**Architecture:** `JsonlExecutorSessionPersistence` owns a root directory. A session lives at `<root>/--<encoded-project>--/<encoded-session>/session.v<N>.jsonl` plus `session.lock`. Reading selects the highest valid generation; a cut final line is ignored and reported; a corrupt middle line fails the read. The header is the first line; every later line is an event envelope.

**Tech Stack:** TypeScript 7, Node `fs/promises`, `node:path`, `node:crypto`, Vitest 3.

**Spec:** `docs/invest/index.html` §08.4/§09.

## Global Constraints

- Exactly one writer per session directory; use an exclusive `session.lock` (O_EXCL) and release it on `close`.
- One `session.vN.jsonl` per session; never rewrite committed lines.
- `append` does not resolve as durable; only `flush` promises crash survival (fsync).
- Do not use `checkpoint.json`, `result.json`, CSV, `events.jsonl`, `audit.jsonl`, or `run.log`.
- Session/project ids are encoded as a single safe path segment; reject escapes.
- Unknown fields are preserved; no schema drift at line level.

## Review Focus

- A torn final line is ignored with a warning; a torn middle line fails recovery instead of silently skipping history.
- `open` on a missing session returns `not-found`; it must not create one.
- A second writer on the same session fails; the lock must be released after failed construction.
- Two generations coexist; the reader selects the highest and never mutates older files.
- A path with `../`, an absolute path, or a slash in the id cannot escape root.

---

### Task 1: Root and path encoding

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/paths.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/paths.spec.ts`

**Interfaces:**
- Produces:
  - `encodePathSegment(value: string): string` — injective, filesystem-safe; uses percent encoding for non `[A-Za-z0-9._-]`.
  - `sessionDirectory(root: string, project: string, executorSessionId: string): string` — `<root>/--<encoded project>--/<encoded id>/`.
  - `sessionFile(directory: string, generation: number): string` — `session.v<N>.jsonl`.
  - Rejects empty ids and any id containing `/`, `\`, or `..`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { encodePathSegment, sessionDirectory, sessionFile } from '../src/paths.ts';

it('encodes ids injectively without escaping the root', () => {
  expect(encodePathSegment('a/b')).toBe('a%2Fb');
  expect(encodePathSegment('a%2Fb')).not.toBe(encodePathSegment('a/b'));
  expect(() => sessionDirectory('/root', 'p', '../x')).toThrow('invalid-id');
});

it('builds the documented layout', () => {
  expect(sessionDirectory('/r', 'dsh-invest', 'es_1')).toBe('/r/--dsh-invest--/es_1');
  expect(sessionFile('/r/--dsh-invest--/es_1', 1)).toBe('/r/--dsh-invest--/es_1/session.v1.jsonl');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/paths.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `paths.ts`**

Use `encodeURIComponent` plus explicit dot/slash rejection; do not normalize away double separators. `sessionDirectory` must resolve the final path and assert it starts with `resolve(root) + sep`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/paths.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl
git commit -m "feat(executor): encode jsonl session paths"
```

---

### Task 2: Header, append, flush, and lock

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/jsonl.spec.ts`

**Interfaces:**
- Produces: `createJsonlExecutorSessionPersistence({ root, project }): ExecutorSessionPersistence`
- `create(header)` writes header + first batch only on first append; `append(events)` rejects non-increasing seq; `flush()` opens fd, writes all pending lines, `fsync`s, closes; `close()` releases lock; `open(id)` acquires lock and returns a writer.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';

it('writes header + events only after flush and reads them back', async () => {
  const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-'));
  try {
    const p = createJsonlExecutorSessionPersistence({ root, project: 'p' });
    const w = await p.create(header('es_1'));
    await w.append([{ seq: 1, time: 2, type: 'session/created', data: {} }]);
    await w.flush();
    expect((await p.read('es_1')).map((e) => e.seq)).toEqual([1]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/jsonl.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the writer**

Use `open(lockPath, 'wx')` for the lock; on any constructor/append failure close the fd and unlink the lock. Keep pending batches in memory; `flush` writes `JSON.stringify` lines + `\n`, `fsync`s, then clears pending. `create` must not write until first `append`. `append` validates continuity against the last written/pending seq.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/jsonl.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/jsonl.spec.ts
git commit -m "feat(executor): append and fsync jsonl session logs"
```

---

### Task 3: Generation, list, and torn-tail recovery

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/recovery.spec.ts`

**Interfaces:**
- `read(id)` selects the highest `session.vN.jsonl`; a final line without `\n` or invalid JSON is dropped with `onWarning('torn-tail')`; an invalid middle line throws `PersistenceError('io')`.
- `list()` returns `{ executorSessionId, createdAt, lastSeq }` from header/last valid event; does not acquire write locks.

- [ ] **Step 1: Write the failing tests**

```ts
it('ignores only a torn final line', async () => {
  // write header + valid event + `{"seq":2` without newline
  expect((await p.read('es_1')).map((e) => e.seq)).toEqual([1]);
  expect(warnings).toContain('torn-tail');
});

it('selects the highest generation', async () => {
  // create session.v1.jsonl and session.v2.jsonl with different seqs
  expect((await p.read('es_1'))[0].seq).toBe(20);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/recovery.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement recovery**

Parse each line with the format package; skip only the final unterminated/invalid line and call `onWarning`; any earlier invalid line throws. Sort generation numbers numerically, choose highest. `list` scans directories read-only.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/recovery.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/recovery.spec.ts
git commit -m "feat(executor): recover torn jsonl tails and generations"
```
