# Executor Session JSONL Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the executor-session persistence contract with one append-only JSONL file per session, an exclusive lock, fsync-on-append, generation selection, and torn-tail recovery.

**Architecture:** `createJsonlExecutorSessionPersistence({ root, project, onWarning })` owns a root directory and one readable project directory. A session lives at `<root>/--<encoded-project>--/<encoded-id>/session.vN.jsonl` plus `session.lock`. The file's first line is the immutable header; every later line is one event envelope. `create` writes nothing until the first `append` or an explicit `flush`; `append` writes the header on first materialization, appends the batch, and fsyncs before resolving; `flush` is an idempotent barrier that also materializes a header-only session. Reading selects the numerically highest generation, drops only an unterminated final line with a warning, and rejects a corrupt middle line. `open` truncates a torn tail before allowing the next append.

**Tech Stack:** TypeScript 7.0.2, Node `node:fs/promises`, `node:path`, `node:os`, `node:crypto`, Vitest 3.2.4.

**Spec:** `docs/invest/index.html` §08.4 / §09 / §09.1.

## Global Constraints

- Exactly one writer per session directory, enforced by an exclusive `session.lock` created with `open(path, 'wx')`. A stale lock whose recorded host is this machine and whose pid is dead is reclaimed once; a live or foreign-host lock rejects `duplicate`.
- One `session.vN.jsonl` per generation; committed lines are never rewritten. `create` starts at generation 1; this plan never bumps a generation, and `open` appends to the highest existing one.
- `create` and `append` do not materialize until there is something to write: `create` makes only the directory and lock; the first non-empty `append` writes the header + batch + fsync. `flush` on a created-but-unwritten session writes the header alone; `close` on that session writes nothing.
- `append` rejects non-contiguous `seq` (`duplicate`) before touching the file; `append([])` is a no-op and never writes.
- Only an unterminated final line (no trailing `\n`) is a torn tail: drop it, warn `torn-tail`, and have `open` truncate the committed prefix before the next append. Any earlier invalid line, an invalid complete final line, an invalid header, or a `seq` gap rejects `io`.
- Session/project ids are encoded into a single safe path segment; a raw id containing `/`, `\`, NUL, or `..` is rejected, and the resolved session directory must stay under the resolved root.
- The root must be absolute; `project === null` maps to `_no-cwd`.
- Unknown event types are handled by the format package's envelope rule; this backend validates the envelope and `seq` only, never the payload guards, so a historical writer cannot make a log unreadable.
- No `checkpoint.json`, `result.json`, CSV, `events.jsonl`, `audit.jsonl`, `run.log`, or per-session sidecar.
- `list()` never acquires a writer lock. A session that cannot be read is skipped with `unreadable-session`; one corrupt session must not hide the rest.

## Review Focus

- A torn final line is ignored with a `torn-tail` warning; a corrupt middle line fails the read instead of silently skipping history.
- `open` on a missing session returns `not-found` and creates neither a directory nor a file.
- A second writer on the same session fails with `duplicate`; a failed `open` releases the lock it acquired.
- Two generations coexist; the reader selects the numerically highest one (`session.v10.jsonl` beats `session.v2.jsonl`) and never mutates the older file.
- A path with `../`, an absolute path, a slash, or a NUL in the id cannot escape the root; a relative root is rejected.
- `close` on a never-appended session leaves no `session.v1.jsonl`, so the session is not listable; `close` after materialization is idempotent.
- A failed first append leaves no header-only file behind, and a later append succeeds.

---

## File Structure

| Path | Create / Modify | Responsibility | Public surface |
|---|---|---|---|
| `packages/session/dsh-invest-executor-session-persistence-jsonl/package.json` | modify | Add format + persistence workspace dependencies and `pnpm install` | — |
| `.../src/types.ts` | create (Task 1) | Warning vocabulary shared by the writer, reader, and options | `ExecutorSessionWarning`, `WarningSink` |
| `.../src/paths.ts` | create | Segment encoding, directory/file layout, generation scan | `SessionPathError`, `SessionPathErrorCode`, `encodePathSegment`, `projectDirectory` (Task 4), `sessionDirectory`, `sessionFile`, `listGenerations` |
| `.../src/lock.ts` | create | Exclusive lock, stale-pid recovery, token-checked release | `SessionLock`, `acquireSessionLock` |
| `.../src/reader.ts` | create | Read one log, recover torn tail, list sessions | `LoadedSession`, `readSessionLog`, `listSessionSummaries` |
| `.../src/jsonl.ts` | create | The persistence factory and writer | `JsonlExecutorSessionPersistenceOptions`, `createJsonlExecutorSessionPersistence` |
| `.../src/index.ts` | modify (grow from placeholder) | Package entry | re-exports every symbol above |
| `.../tests/paths.spec.ts` | create | Task 1 tests | — |
| `.../tests/lock.spec.ts` | create | Task 2 tests | — |
| `.../tests/jsonl.spec.ts` | create | Task 3 tests | — |
| `.../tests/recovery.spec.ts` | create | Task 4 tests | — |
| `.../tests/contract.spec.ts` | create | Task 5 runs the shared persistence contract | — |

Dependency direction: `jsonl → persistence, format`; `reader → format, persistence (PersistenceError)`; `lock` and `paths` import only Node built-ins and `PersistenceError`; `tests → src`. No file imports `packages/dsh-invest` or React.

---

### Task 1: Paths, encoding, and generation scan

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/types.ts`
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/paths.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/package.json`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/paths.spec.ts`

**Interfaces:**
- Consumes: `PersistenceError` from `dsh-invest-executor-session-persistence`.
- Produces:
  - `type SessionPathErrorCode = 'invalid-root' | 'invalid-id' | 'invalid-generation' | 'escape'`
  - `class SessionPathError extends Error { readonly code: SessionPathErrorCode }`
  - `encodePathSegment(value: string): string`
  - `sessionDirectory(root: string, project: string | null, executorSessionId: string): string`
  - `sessionFile(directory: string, generation: number): string`
  - `listGenerations(directory: string): Promise<number[]>`
  - `interface ExecutorSessionWarning { code: 'torn-tail' | 'unreadable-session'; file: string; detail?: string }`
  - `type WarningSink = (warning: ExecutorSessionWarning) => void`

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import {
  encodePathSegment,
  listGenerations,
  sessionDirectory,
  sessionFile,
} from '../src/paths.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

test('encodes ids injectively into one safe segment', () => {
  expect(encodePathSegment('a/b')).toBe('a%2Fb');
  expect(encodePathSegment('a%2Fb')).toBe('a%252Fb');
  expect(encodePathSegment('a/b')).not.toBe(encodePathSegment('a%2Fb'));
  expect(encodePathSegment('  ')).toBe('%20%20');
});

test('builds the documented layout', () => {
  expect(sessionDirectory('/r', 'dsh-invest', 'es_1')).toBe('/r/--dsh-invest--/es_1');
  expect(sessionFile('/r/--dsh-invest--/es_1', 1)).toBe('/r/--dsh-invest--/es_1/session.v1.jsonl');
  expect(sessionDirectory('/r', null, 'es_1')).toBe('/r/_no-cwd/es_1');
});

test('rejects empty and traversal-shaped ids', () => {
  expect(() => sessionDirectory('/r', 'p', '')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', '../x')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a/b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a\\b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a\u0000b')).toThrow('invalid-id');
  expect(() => sessionDirectory('/r', 'p', 'a..b')).toThrow('invalid-id');
});

test('rejects a relative root and a non-positive generation', () => {
  expect(() => sessionDirectory('relative', 'p', 'es_1')).toThrow('invalid-root');
  expect(() => sessionFile('/r/s', 0)).toThrow('invalid-generation');
  expect(() => sessionFile('/r/s', 1.5)).toThrow('invalid-generation');
});

test('lists generations numerically and ignores other files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-paths-'));
  dirs.push(dir);
  await writeFile(join(dir, 'session.v2.jsonl'), '');
  await writeFile(join(dir, 'session.v10.jsonl'), '');
  await writeFile(join(dir, 'session.lock'), '');
  await writeFile(join(dir, 'notes.txt'), '');
  expect(await listGenerations(dir)).toEqual([2, 10]);
});

test('returns an empty generation list for a missing directory', async () => {
  expect(await listGenerations('/definitely/missing/executor-dir')).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/paths.spec.ts`

Expected: FAIL — cannot resolve `../src/paths.ts`.

- [ ] **Step 3: Implement `paths.ts` and add the dependencies**

`SessionPathError` prefixes every message with its code (`invalid-id: ...`) and sets `name = 'SessionPathError'`.

- `encodePathSegment(value)`: reject empty (via the caller, not here) and return `encodeURIComponent(value)`. `encodeURIComponent` percent-encodes `/`, `\`, NUL and `%`, so the result is a single segment and injective (`a/b` → `a%2Fb`, `a%2Fb` → `a%252Fb`).
- `sessionDirectory(root, project, executorSessionId)`:
  1. `isAbsolute(root)` or `SessionPathError('invalid-root')`.
  2. Reject an empty id, an id containing `/`, `\`, `\u0000`, or `..` → `invalid-id`.
  3. `project === null` → `_no-cwd`; otherwise reject an empty project or one containing `..`/NUL and build `--${encodePathSegment(project)}--`.
  4. `join(resolve(root), projectSegment, encodePathSegment(id))`; assert the result equals the expected join and starts with `resolve(root) + sep`; otherwise `SessionPathError('escape')`.
- `sessionFile(directory, generation)`: generation must be a positive safe integer, else `invalid-generation`; return `join(directory, \`session.v${generation}.jsonl\`)`.
- `listGenerations(directory)`: `readdir(directory)`; ENOENT → `[]`; keep entries matching `/^session\.v(\d+)\.jsonl$/`; return the numbers sorted ascending.

In `package.json`, add:

```json
"dependencies": {
  "dsh-invest-executor-session-format": "workspace:*",
  "dsh-invest-executor-session-persistence": "workspace:*"
}
```

Create `types.ts` with the warning interface and `WarningSink` type. Append to `src/index.ts`:

```ts
export * from './types.ts';
export * from './paths.ts';
```

Then run `pnpm install` at the repository root.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/paths.spec.ts`

Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/package.json packages/session/dsh-invest-executor-session-persistence-jsonl/src/paths.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/paths.spec.ts pnpm-lock.yaml
git commit -m "feat(executor): encode jsonl session paths"
```

---

### Task 2: Session lock

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/lock.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/lock.spec.ts`

**Interfaces:**
- Consumes: `PersistenceError`.
- Produces:
  - `interface SessionLock { readonly path: string; release(): Promise<void> }`
  - `acquireSessionLock(directory: string): Promise<SessionLock>`

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { acquireSessionLock } from '../src/lock.ts';

const STALE_PID = 2_147_483_647;
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

test('one lock per directory; release allows reacquisition', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-lock-'));
  dirs.push(dir);
  const lock = await acquireSessionLock(dir);
  expect(lock.path).toBe(join(dir, 'session.lock'));
  await expect(acquireSessionLock(dir)).rejects.toMatchObject({ code: 'duplicate' });
  await lock.release();
  const again = await acquireSessionLock(dir);
  await again.release();
});

test('release is idempotent and never deletes a replaced lock', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-lock-'));
  dirs.push(dir);
  const lock = await acquireSessionLock(dir);
  await writeFile(lock.path, JSON.stringify({ token: 'other', pid: process.pid, host: hostname() }));
  await lock.release();
  await lock.release();
  expect(await readFile(lock.path, 'utf8')).toContain('other');
});

test('reclaims a lock whose recorded process is gone', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-lock-'));
  dirs.push(dir);
  await writeFile(
    join(dir, 'session.lock'),
    JSON.stringify({ token: 'dead', pid: STALE_PID, host: hostname(), createdAt: 1 }),
  );
  const lock = await acquireSessionLock(dir);
  await lock.release();
});

test('does not reclaim a lock recorded on another host', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'executor-lock-'));
  dirs.push(dir);
  await writeFile(
    join(dir, 'session.lock'),
    JSON.stringify({ token: 'remote', pid: STALE_PID, host: 'another-host', createdAt: 1 }),
  );
  await expect(acquireSessionLock(dir)).rejects.toMatchObject({ code: 'duplicate' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/lock.spec.ts`

Expected: FAIL — cannot resolve `../src/lock.ts`.

- [ ] **Step 3: Implement `lock.ts`**

- `acquireSessionLock(directory)`: `mkdir(directory, { recursive: true })`; attempt at most twice:
  1. `open(join(directory, 'session.lock'), 'wx')`.
  2. On success write `JSON.stringify({ token: randomUUID(), pid: process.pid, host: hostname(), createdAt: Date.now() }) + '\n'`, close, and return `{ path, release }` with the token captured in a closure.
  3. On `EEXIST`: read the lock; if the file vanished, retry once. Parse it as `{ token?, pid?, host? }`; if `host === hostname()` and `pid` is a positive safe integer that is not alive, `unlink` and retry once. Otherwise throw `PersistenceError('duplicate', \`session is locked by ${host}:${pid}\`)`.
  4. Anything else (`EACCES`, parse failure, foreign host) → `PersistenceError('duplicate')`; do not delete a lock you cannot attribute.
- `isAlive(pid)`: `process.kill(pid, 0)`; resolve true; on `ESRCH` or `EINVAL` false; `EPERM` true; any other error true (conservative).
- `release()`: read the lock file; ENOENT → resolve; parse; if `token` differs from the token captured at acquisition → resolve without unlinking; otherwise `unlink` and ignore ENOENT. Release is idempotent.

Append `export * from './lock.ts';` to `src/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/lock.spec.ts`

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/src/lock.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/lock.spec.ts
git commit -m "feat(executor): add exclusive jsonl session lock"
```

---

### Task 3: Materialize, append, flush, close, and reopen

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/jsonl.spec.ts`

**Interfaces:**
- Consumes: `paths.ts`, `lock.ts`, `parseExecutorSessionHeader`, `PersistenceError`, the persistence contract, `sampleHeader` from `dsh-invest-executor-session-persistence/testing`.
- Produces:
  - `interface JsonlExecutorSessionPersistenceOptions { root: string; project: string | null; onWarning?: WarningSink }`
  - `createJsonlExecutorSessionPersistence(options): ExecutorSessionPersistence`

- [ ] **Step 1: Write the failing test**

```ts
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';
import { sessionDirectory, sessionFile } from '../src/paths.ts';

const ev = (seq: number): ExecutorEvent => ({ seq, time: 1762596180000 + seq, type: 'order/ack', data: {} });
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-'));
  roots.push(root);
  return { root, persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }) };
}

test('create writes nothing; the first append materializes header + batch', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_1'));
  const file = sessionFile(sessionDirectory(root, 'p', 'es_1'), 1);
  expect(existsSync(file)).toBe(false);

  await writer.append([ev(1)]);
  expect(existsSync(file)).toBe(true);
  const lines = (await readFile(file, 'utf8')).trimEnd().split('\n');
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]!)).toMatchObject({ type: 'executor-session', version: 1 });
  expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('flush materializes a header-only session', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_2', 7));
  await writer.flush();
  const file = sessionFile(sessionDirectory(root, 'p', 'es_2'), 1);
  expect((await readFile(file, 'utf8')).trimEnd().split('\n')).toHaveLength(1);
  expect(await persistence.read('es_2')).toEqual([]);
  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_2', createdAt: 7, lastSeq: 0 },
  ]);
  await writer.close();
});

test('a failed append rejects io and a later append succeeds', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_3'));
  const file = sessionFile(sessionDirectory(root, 'p', 'es_3'), 1);
  await mkdir(file, { recursive: true });

  await expect(writer.append([ev(1)])).rejects.toMatchObject({ code: 'io' });
  await rmdir(file);

  await writer.append([ev(1)]);
  expect((await persistence.read('es_3')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('close is idempotent, rejects later writes, and releases the lock', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_4'));
  await writer.append([ev(1)]);
  await writer.close();
  await writer.close();
  await expect(writer.append([ev(2)])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.append([])).rejects.toMatchObject({ code: 'closed' });
  await expect(writer.flush()).rejects.toMatchObject({ code: 'closed' });

  const reopened = await persistence.open('es_4');
  await reopened.append([ev(2)]);
  expect((await persistence.read('es_4')).map((event) => event.seq)).toEqual([1, 2]);
  await reopened.close();
});

test('close before any append leaves no file and no listable session', async () => {
  const { root, persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_5'));
  await writer.close();
  expect(existsSync(sessionFile(sessionDirectory(root, 'p', 'es_5'), 1))).toBe(false);
  await expect(persistence.read('es_5')).rejects.toMatchObject({ code: 'not-found' });
  expect(await persistence.list()).toEqual([]);
});

test('create rejects an existing session and open rejects a missing one', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_6'));
  await writer.append([ev(1)]);
  await expect(persistence.create(sampleHeader('es_6'))).rejects.toMatchObject({ code: 'duplicate' });
  await expect(persistence.open('missing')).rejects.toMatchObject({ code: 'not-found' });
  await expect(persistence.open('es_6')).rejects.toMatchObject({ code: 'duplicate' });
  await writer.close();
});

test('append rejects a gap before writing it', async () => {
  const { persistence } = await setup();
  const writer = await persistence.create(sampleHeader('es_7'));
  await writer.append([ev(1)]);
  await expect(writer.append([ev(3)])).rejects.toMatchObject({ code: 'duplicate' });
  expect((await persistence.read('es_7')).map((event) => event.seq)).toEqual([1]);
  await writer.close();
});

test('an id that cannot become a path segment rejects as io', async () => {
  const { persistence } = await setup();
  await expect(persistence.create(sampleHeader('a/b'))).rejects.toMatchObject({ code: 'io' });
  expect(await persistence.list()).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/jsonl.spec.ts`

Expected: FAIL — cannot resolve `../src/jsonl.ts`.

- [ ] **Step 3: Implement `jsonl.ts`**

Writer state: `header`, `lastSeq`, `materialized` (a file with a header exists), `closed`, `generation`, `lock`, and a private promise chain `queue` serializing `append`/`flush`/`close`. `append` and `flush` reject `closed` synchronously before enqueueing; `append([])` resolves without touching the file.

`create(header)`:

1. `const parsed = parseExecutorSessionHeader(header)`; a format error propagates unchanged.
2. `directory = sessionDirectory(root, project, parsed.executorSessionId)`; wrap a `SessionPathError` into `PersistenceError('io', error.message, { cause: error })` so a backend never leaks a second error class. `if ((await listGenerations(directory)).length > 0) throw new PersistenceError('duplicate')`.
3. `lock = await acquireSessionLock(directory)`; if any later step throws, release the lock.
4. Return the writer with `lastSeq = 0`, `materialized = false`, `generation = 1`.

`open(id)`:

1. `directory = sessionDirectory(root, project, id)` (a `SessionPathError` maps to `io`); `generations = await listGenerations(directory)`; empty → `not-found`.
2. `generation = generations.at(-1)!`; read the file with Task 3's inline reader: parse the header line and every event line, and set `lastSeq` to the last event's seq. A line without a trailing newline is `io` in this task; Task 4 replaces this read with `readSessionLog` and adds torn-tail truncation.
3. `lock = await acquireSessionLock(directory)`; if it fails, rethrow (`duplicate`).
4. Return the writer with `header` from the file, `lastSeq` from the file, `materialized = true`, `generation`.

`append(events)` inside the queue:

1. Validate the batch against `lastSeq` (first seq `lastSeq + 1`, then `+1` each); a violation rejects `duplicate` and writes nothing.
2. `sizeBefore = stat(file).size ?? 0` (ENOENT → 0).
3. `handle = open(file, 'a')`; if `sizeBefore === 0`, write `JSON.stringify(header) + '\n'`; write each line `JSON.stringify(event) + '\n'`; `await handle.sync()`; `await handle.close()`.
4. On any error: close the handle (ignore errors); if `sizeBefore === 0` `unlink(file)` (ignore ENOENT), else `truncate(file, sizeBefore)` (ignore errors); reject `new PersistenceError('io', message, { cause })`; keep `lastSeq` unchanged.
5. On success: `materialized = true`, `lastSeq = last event seq`.

`flush()` inside the queue: if `materialized`, `open(file, 'a')` → `sync()` → `close()`; else write `JSON.stringify(header) + '\n'`, `sync`, close, `materialized = true`. A failure rejects `io` and keeps the writer usable; a retry repeats the same write (an existing header-only file is not rewritten when `materialized` is already true).

`close()`: if already closed resolve. Set `closed = true` synchronously, then release the lock in a `finally`; a release error rejects `io`. There is no pending write to drain: every accepted `append` and every `flush` already fsynced before resolving. A second `close` resolves without re-releasing (the lock's `release` is idempotent anyway). A never-materialized session releases the lock and leaves no file.

`read(id)` and `list()` are implemented inline in this task with the plain "read the highest generation's lines, validate header/events/seq, scan the project directory" logic. Task 4 extracts that logic into `reader.ts` and replaces both methods with `readSessionLog`/`listSessionSummaries`; the extraction is behaviour-preserving for this task's files (no torn tails, one session). Do not implement torn-tail handling twice: this task may treat a file without a trailing newline as `io`, and Task 4 replaces that branch with recovery.

Concretely, implement in this task:

```ts
export interface JsonlExecutorSessionPersistenceOptions {
  root: string;
  project: string | null;
  onWarning?: WarningSink;
}
```

`createJsonlExecutorSessionPersistence` validates `isAbsolute(root)` via `sessionDirectory`'s first use (or eagerly) and returns the `ExecutorSessionPersistence` object.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/jsonl.spec.ts`

Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/jsonl.spec.ts
git commit -m "feat(executor): append and fsync jsonl session logs"
```

---

### Task 4: Reader, generations, torn tail, and list

**Files:**
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/reader.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts`
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/recovery.spec.ts`

**Interfaces:**
- Consumes: `parseExecutorSessionHeader`, `parseExecutorEvent`, `assertEventSequence`, `ExecutorSessionHeader`, `ExecutorEvent`, `PersistenceError`, `ExecutorSessionSummary`, `listGenerations`, `sessionFile`, `ExecutorSessionWarning`.
- Produces:
  - `interface LoadedSession { header: ExecutorSessionHeader; events: readonly ExecutorEvent[]; validBytes: number }`
  - `readSessionLog(file: string, options?: { onWarning?: (warning: ExecutorSessionWarning) => void }): Promise<LoadedSession>`
  - `listSessionSummaries(projectDirectory: string, options?: { onWarning?: (warning: ExecutorSessionWarning) => void }): Promise<readonly ExecutorSessionSummary[]>`

- [ ] **Step 1: Write the failing tests**

```ts
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorSessionWarning } from '../src/types.ts';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';
import { sessionDirectory, sessionFile } from '../src/paths.ts';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';

const warnings: ExecutorSessionWarning[] = [];
const roots: string[] = [];
afterEach(async () => {
  warnings.length = 0;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'executor-recovery-'));
  roots.push(root);
  const persistence = createJsonlExecutorSessionPersistence({
    root, project: 'p', onWarning: (warning) => warnings.push(warning),
  });
  return { root, persistence };
}

const headerLine = (id: string, createdAt = 1) => JSON.stringify(sampleHeader(id, createdAt)) + '\n';
const eventLine = (seq: number, type: string, data: unknown = {}) =>
  JSON.stringify({ seq, time: seq, type, data }) + '\n';

async function writeLog(root: string, id: string, body: string): Promise<string> {
  const dir = sessionDirectory(root, 'p', id);
  await mkdir(dir, { recursive: true });
  const file = sessionFile(dir, 1);
  await writeFile(file, body);
  return file;
}

test('selects the numerically highest generation and keeps older files intact', async () => {
  const { root, persistence } = await setup();
  const dir = sessionDirectory(root, 'p', 'es_1');
  await mkdir(dir, { recursive: true });
  const v1 = sessionFile(dir, 1);
  const v2 = sessionFile(dir, 2);
  await writeFile(v1, headerLine('es_1') + eventLine(1, 'title/title'));
  await writeFile(v2, headerLine('es_1') + eventLine(1, 'order/ack') + eventLine(2, 'fill/fill'));
  const before = await readFile(v1, 'utf8');

  const events = await persistence.read('es_1');
  expect(events.map((event) => event.type)).toEqual(['order/ack', 'fill/fill']);
  expect(await readFile(v1, 'utf8')).toBe(before);
});

test('drops only an unterminated final line with a torn-tail warning', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_2',
    headerLine('es_2') + eventLine(1, 'order/ack') + '{"seq":2,"time":2,"type":"title/title","data":{',
  );
  expect((await persistence.read('es_2')).map((event) => event.seq)).toEqual([1]);
  expect(warnings.map((warning) => warning.code)).toContain('torn-tail');
});

test('drops a complete JSON line that has no trailing newline', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_3',
    headerLine('es_3') + eventLine(1, 'order/ack') + JSON.stringify({
      seq: 2, time: 2, type: 'title/title', data: {},
    }),
  );
  expect((await persistence.read('es_3')).map((event) => event.seq)).toEqual([1]);
  expect(warnings.map((warning) => warning.code)).toContain('torn-tail');
});

test('rejects a corrupt middle line instead of skipping history', async () => {
  const { root, persistence } = await setup();
  await writeLog(
    root,
    'es_4',
    headerLine('es_4') + eventLine(1, 'order/ack') + 'not-json\n' + eventLine(3, 'order/ack'),
  );
  await expect(persistence.read('es_4')).rejects.toMatchObject({ code: 'io' });
});

test('rejects an invalid complete final line and a seq gap', async () => {
  const { root, persistence } = await setup();
  await writeLog(root, 'es_5', headerLine('es_5') + eventLine(1, 'order/ack') + '{"seq":2,"time":2\n');
  await expect(persistence.read('es_5')).rejects.toMatchObject({ code: 'io' });

  await writeLog(root, 'es_6', headerLine('es_6') + eventLine(1, 'order/ack') + eventLine(3, 'order/ack'));
  await expect(persistence.read('es_6')).rejects.toMatchObject({ code: 'io' });
});

test('open truncates a torn tail before the next append', async () => {
  const { root, persistence } = await setup();
  const file = await writeLog(
    root,
    'es_7',
    headerLine('es_7') + eventLine(1, 'order/ack') + JSON.stringify({
      seq: 2, time: 2, type: 'title/title', data: {},
    }),
  );
  const writer = await persistence.open('es_7');
  await writer.append([{ seq: 2, time: 3, type: 'title/title', data: {} }]);
  await writer.close();

  expect((await readFile(file, 'utf8')).endsWith('\n')).toBe(true);
  expect((await persistence.read('es_7')).map((event) => event.seq)).toEqual([1, 2]);
});

test('list is read-only, sorted, and skips an unreadable session with a warning', async () => {
  const { root, persistence } = await setup();
  await writeLog(root, 'es_2', headerLine('es_2', 2) + eventLine(1, 'order/ack'));
  await writeLog(
    root,
    'es_1',
    headerLine('es_1', 1) + eventLine(1, 'order/ack') + eventLine(2, 'order/ack'),
  );
  await writeLog(root, 'es_bad', '{"type":"nope"}\n');

  expect(await persistence.list()).toEqual([
    { executorSessionId: 'es_1', createdAt: 1, lastSeq: 2 },
    { executorSessionId: 'es_2', createdAt: 2, lastSeq: 1 },
  ]);
  expect(warnings.map((warning) => warning.code)).toContain('unreadable-session');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/recovery.spec.ts`

Expected: FAIL — `readSessionLog`/generation selection not implemented.

- [ ] **Step 3: Implement `reader.ts` and wire it into `jsonl.ts`**

`readSessionLog(file, options)`:

1. `text = await readFile(file, 'utf8')`; ENOENT → `PersistenceError('not-found')`; other fs errors → `io`.
2. `endsWithNewline = text.endsWith('\n')`. Split into lines, dropping the final empty element when the file ends with `\n`. A file with no header line → `io`. If `!endsWithNewline` and there is no `\n` at all, the header itself is torn: reject `io` (there is no recoverable prefix).
3. Header: `JSON.parse(lines[0])` then `parseExecutorSessionHeader`; any failure → `io('invalid header at <file>')`.
4. If `!endsWithNewline`, remove the final line and call `onWarning({ code: 'torn-tail', file })`. A single-line file without `\n` therefore loses its only event and keeps its header. Every *remaining* line is then a complete line and is validated with no exemption — a complete invalid line before the torn tail is corruption, not a torn record.
5. Each remaining line: `JSON.parse` then `parseExecutorEvent`; wrap any failure in `io('invalid event at <file>:<line>')`.
6. `assertEventSequence(events)`; wrap failure in `io`.
7. `validBytes = endsWithNewline ? Buffer.byteLength(text) : Buffer.byteLength(text.slice(0, text.lastIndexOf('\n') + 1))`.
8. Return `{ header, events, validBytes }`.

`listSessionSummaries(projectDirectory, options)`:

1. `readdir(projectDirectory, { withFileTypes: true })`; ENOENT → `[]`.
2. For each directory entry (skip non-directories), `listGenerations(entryPath)`; no generation → skip (unmaterialized).
3. `readSessionLog(sessionFile(entryPath, generations.at(-1)!))`; on any error call `onWarning({ code: 'unreadable-session', file, detail })` and skip.
4. Build `{ executorSessionId: decodeURIComponent(basename(entryPath)), createdAt: header.createdAt, lastSeq: events.at(-1)?.seq ?? 0 }`; if percent-decoding throws, warn `unreadable-session` and skip.
5. Sort by `createdAt`, then `executorSessionId`. Never acquire a lock.

In `jsonl.ts`, replace Task 3's inline `read`/`list` with delegation, and replace `open`'s inline file read with `readSessionLog`. `read(id)`: directory → generations → highest → `readSessionLog` → `events`; a missing directory or generation is `not-found`. `list()` is `listSessionSummaries(projectDirectory(root, project))`. In `open`, after acquiring the lock, `if (loaded.validBytes < (await stat(file)).size) await truncate(file, loaded.validBytes)`; this is the torn-tail repair and it must happen while holding the lock and before returning. Wrap the post-lock read/truncate/create-writer work in a `try`; on any failure release the lock and rethrow, so a failed `open` never leaves the session locked. Add the `projectDirectory` helper in this task:

```ts
export function projectDirectory(root: string, project: string | null): string
```

`sessionDirectory` delegates to it. Append both new exports to `src/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/recovery.spec.ts`

Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl/src/reader.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/paths.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/jsonl.ts packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts packages/session/dsh-invest-executor-session-persistence-jsonl/tests/recovery.spec.ts
git commit -m "feat(executor): recover torn jsonl tails and generations"
```

---

### Task 5: Run the shared persistence contract

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-persistence-jsonl/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-persistence-jsonl/tests/contract.spec.ts`

**Interfaces:**
- Consumes: `describeExecutorSessionPersistenceContract` from `dsh-invest-executor-session-persistence/testing`.
- Produces: proof that the JSONL backend satisfies the same observable contract as the in-memory adapter.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';

describeExecutorSessionPersistenceContract({
  label: 'jsonl',
  setup: async () => {
    const root = await mkdtemp(join(tmpdir(), 'executor-contract-'));
    return {
      persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }),
      dispose: async () => {
        await rm(root, { recursive: true, force: true });
      },
    };
  },
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run tests/contract.spec.ts`

Expected: FAIL — at least one contract test fails (or the `./testing` subpath is unresolved if plan 02 was not run; stop and run plan 02 first).

- [ ] **Step 3: Fix the backend, not the suite**

Do not edit `dsh-invest-executor-session-persistence/testing`. When a contract test fails, fix `jsonl.ts`/`reader.ts`/`lock.ts`. The usual causes are: a writer that does not release the lock on a failed `open`, a `read` that returns shared event objects, a `list` that includes an unmaterialized session, or a `close` that leaves the lock held.

- [ ] **Step 4: Run the whole package**

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run`

Expected: PASS (33 tests across five files: 6 paths + 4 lock + 8 jsonl + 7 recovery + 8 contract).

Run: `pnpm --filter dsh-invest-executor-session-persistence-jsonl run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-persistence-jsonl
git commit -m "test(executor): run persistence contract against jsonl backend"
```
